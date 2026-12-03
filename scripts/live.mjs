import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  access,
  copyFile,
  mkdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { decryptBackup, encryptBackup } from "./live-backup.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const deploy = path.join(root, "deploy");
const state = path.join(deploy, "state");
const secrets = path.join(state, "secrets");
const compose = [
  "compose",
  "--env-file",
  "deploy/.env.live",
  "-f",
  "deploy/compose.live.yaml",
];
if (process.env.LIVE_IMAGES === "1")
  compose.push("-f", "deploy/compose.images.yaml");
// The smoke override binds loopback and uses Caddy's internal CA, never public ACME.
if (process.env.LIVE_SMOKE === "1")
  compose.push("-f", "deploy/compose.smoke.yaml");

function docker(args, stdio = "inherit") {
  const child = spawn("docker", [...compose, ...args], { cwd: root, stdio });
  const done = new Promise((resolve, reject) => {
    child.once("error", () => reject(new Error("Docker could not be started")));
    child.once("close", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`Docker command failed (${code})`)),
    );
  });
  // Callers can attach the real handler after setting up a stream pipeline.
  done.catch(() => {});
  return { child, done };
}
async function run(args) {
  await docker(args).done;
}
async function secret(name, value) {
  // Directory is host-private (0700). Bind-mounted app secrets must be readable
  // by the unprivileged container UID; Compose cannot remap bind-file ownership.
  await writeFile(path.join(secrets, name), value + "\n", {
    flag: "wx",
    mode: name === "backup_key" ? 0o600 : 0o644,
  });
}
async function init() {
  const env = path.join(deploy, ".env.live");
  // Never overwrite credentials or re-key an existing installation.
  for (const target of [env, state]) {
    try {
      await access(target);
    } catch {
      continue;
    }
    throw new Error(
      "Live configuration already exists; initialization cannot overwrite it",
    );
  }
  await mkdir(secrets, { recursive: true, mode: 0o700 });
  const password = randomBytes(32).toString("hex");
  await secret("postgres_password", password);
  await secret(
    "database_url",
    `postgres://whatsapp:${password}@postgres:5432/whatsapp?sslmode=disable`,
  );
  await secret("credential_key", randomBytes(32).toString("base64"));
  await secret("meta_verify_token", randomBytes(32).toString("hex"));
  await secret("meta_app_secret", "");
  await secret("smtp_password", "");
  // This key remains on the host; application containers never receive it.
  await secret("backup_key", randomBytes(32).toString("base64"));
  await copyFile(path.join(deploy, ".env.live.example"), env);
  console.log(
    "Initialized independent live secrets. Edit deploy/.env.live before startup. No service was started.",
  );
}
async function backupKey() {
  const key = Buffer.from(
    (await readFile(path.join(secrets, "backup_key"), "utf8")).trim(),
    "base64",
  );
  if (key.length !== 32) throw new Error("Backup key must encode 32 bytes");
  return key;
}
async function backup() {
  const key = await backupKey();
  const dir = path.join(state, "backups");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const target = path.join(
    dir,
    `${new Date().toISOString().replaceAll(/[:.]/g, "-")}-${randomBytes(4).toString("hex")}.dump.enc`,
  );
  const { child, done } = docker(
    [
      "exec",
      "-T",
      "postgres",
      "pg_dump",
      "-U",
      "whatsapp",
      "-d",
      "whatsapp",
      "--format=custom",
      "--no-owner",
      "--no-acl",
    ],
    ["ignore", "pipe", "inherit"],
  );
  try {
    await Promise.all([done, encryptBackup(child.stdout, target, key)]);
  } catch {
    child.kill();
    await rm(target, { force: true });
    throw new Error("Backup failed; incomplete archive removed");
  }
  console.log(`Encrypted backup saved: ${path.relative(root, target)}`);
  console.log(
    "Copy this archive off-host and escrow backup_key and credential_key separately.",
  );
}
async function restore(archive, keep = false) {
  if (!archive)
    throw new Error(
      "Usage: node scripts/live.mjs restore-drill|restore-recovery <archive.dump.enc>",
    );
  const target = `restore_${keep ? "recovery" : "drill"}_${randomBytes(12).toString("hex")}`;
  const plain = path.join(state, `${target}.dump`);
  let created = false;
  let verified = false;
  try {
    await decryptBackup(path.resolve(archive), plain, await backupKey());
    await run(["exec", "-T", "postgres", "createdb", "-U", "whatsapp", target]);
    created = true;
    const { child, done } = docker(
      [
        "exec",
        "-T",
        "postgres",
        "pg_restore",
        "-U",
        "whatsapp",
        "-d",
        target,
        "--exit-on-error",
        "--single-transaction",
        "--no-owner",
        "--no-acl",
      ],
      ["pipe", "inherit", "inherit"],
    );
    try {
      await Promise.all([done, pipeline(createReadStream(plain), child.stdin)]);
    } catch {
      child.kill();
      throw new Error("Restore drill failed");
    }
    await run([
      "exec",
      "-T",
      "postgres",
      "psql",
      "-U",
      "whatsapp",
      "-d",
      target,
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      keep
        ? "SELECT current_database(), to_regclass('public.schema_migrations') AS migrations"
        : "SELECT (SELECT count(*) FROM users) AS users, (SELECT count(*) FROM conversations) AS conversations, (SELECT count(*) FROM river_job) AS jobs, (SELECT version FROM schema_migrations) AS schema_version",
    ]);
    verified = true;
    console.log(keep
      ? `Restored ${target} for operator validation and queue review.`
      : "Restore drill passed in a disposable database. Application database was unchanged.");
  } finally {
    await rm(plain, { force: true });
    if (created && !(keep && verified))
      await run(["exec", "-T", "postgres", "dropdb", "-U", "whatsapp", target]);
  }
}

try {
  const [command, arg] = process.argv.slice(2);
  switch (command) {
    case "init":
      await init();
      break;
    case "prepare-mail":
      try {
        await secret("smtp_password", "");
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
      }
      console.log(
        "SMTP secret file is available. Existing credentials were preserved.",
      );
      break;
    case "config":
      await run(["config", "--quiet"]);
      break;
    case "up":
      await run(["up", "--build", "-d", "--wait", "--wait-timeout", "180"]);
      break;
    case "up-images":
      if (process.env.LIVE_IMAGES !== "1") throw new Error("Set LIVE_IMAGES=1");
      await run(["up", "--no-build", "--pull", "never", "-d", "--wait", "--wait-timeout", "180"]);
      break;
    case "status":
      await run(["ps", "--all"]);
      break;
    case "logs":
      await run(["logs", "--tail", "100", ...(arg ? [arg] : [])]);
      break;
    case "down":
      await run(["down"]);
      break; // Never deletes persistent volumes.
    case "backup":
      await backup();
      break;
    case "restore-drill":
      await restore(arg);
      break;
    case "restore-recovery":
      await restore(arg, true);
      break;
    default:
      throw new Error(
        "Usage: node scripts/live.mjs init|prepare-mail|config|up|up-images|status|logs [service]|down|backup|restore-drill <archive>|restore-recovery <archive>",
      );
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
