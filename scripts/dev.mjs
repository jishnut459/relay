// Local development: Postgres and Mailpit in Docker, API and frontend on this machine.
// Usage: node scripts/dev.mjs
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backend = path.join(root, "backend");
const frontend = path.join(root, "frontend");
const windows = process.platform === "win32";

export function settings(dotenvText, shellEnv) {
  const env = { ...parseEnv(dotenvText), ...shellEnv };
  const get = (name, fallback) => env[name] || fallback;
  const webPort = Number(get("FRONTEND_PORT", 3000));
  const apiPort = Number(get("API_PORT", 8080));
  const user = encodeURIComponent(get("POSTGRES_USER", "whatsapp"));
  const password = encodeURIComponent(get("POSTGRES_PASSWORD", "localdev_only_change_me"));
  const database = get("POSTGRES_DB", "whatsapp");
  const defaults = {
    APP_ENV: "local",
    API_ADDR: `127.0.0.1:${apiPort}`,
    APP_ORIGIN: `http://localhost:${webPort}`,
    DATABASE_URL: `postgres://${user}:${password}@localhost:${get("POSTGRES_PORT", 5432)}/${database}?sslmode=disable`,
    SMTP_ADDR: `localhost:${get("SMTP_PORT", 1025)}`,
    SMTP_FROM: get("SMTP_FROM", "support@example.test"),
    META_APP_SECRET: "local-webhook-test-secret",
    META_VERIFY_TOKEN: "local-webhook-verify-token",
  };
  // Variables already set in the shell win over the local defaults.
  const apiEnv = Object.fromEntries(
    Object.entries(defaults).map(([name, value]) => [name, shellEnv[name] || value]),
  );
  const webEnv = { API_INTERNAL_URL: shellEnv.API_INTERNAL_URL || `http://127.0.0.1:${apiPort}` };
  return { webPort, apiPort, mailPort: Number(get("MAIL_PORT", 8025)), apiEnv, webEnv };
}

export function isWatched(relativePath) {
  return /(\.go|(^|[\\/])go\.(mod|sum))$/.test(relativePath);
}

// Next prints its bind address, but sign-in only accepts the localhost origin.
export function webLine(line, webPort) {
  return line.replace(`http://127.0.0.1:${webPort}`, `http://localhost:${webPort}`);
}

// Windows allows the same port on different addresses, so try each one.
export async function portFree(port) {
  for (const host of ["127.0.0.1", "0.0.0.0", "::"]) {
    const free = await new Promise((resolve) => {
      const server = net.createServer();
      server.once("error", (error) => resolve(error.code !== "EADDRINUSE"));
      server.listen(port, host, () => server.close(() => resolve(true)));
    });
    if (!free) return false;
  }
  return true;
}

class Stop extends Error {}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit", ...options });
  if (result.status !== 0) throw new Stop(`\`${command} ${args.join(" ")}\` failed.`);
}

function requireTool(command, args, message) {
  if (spawnSync(command, args, { stdio: "ignore" }).status !== 0) throw new Stop(message);
}

const running = new Set();

function start(label, command, args, options, format = (line) => line) {
  const child = spawn(command, args, {
    stdio: ["ignore", "pipe", "pipe"],
    detached: !windows, // a process group of its own, so the whole tree can be stopped
    ...options,
  });
  for (const stream of [child.stdout, child.stderr]) {
    readline.createInterface({ input: stream }).on("line", (line) => console.log(`${label} | ${format(line)}`));
  }
  running.add(child);
  child.done = new Promise((resolve) => {
    child.once("error", (error) => {
      console.error(`${label} | ${error.message}`);
      running.delete(child);
      resolve(1);
    });
    child.once("close", (code) => {
      running.delete(child);
      resolve(code);
    });
  });
  return child;
}

async function stop(child) {
  if (!child || !running.has(child)) return;
  child.stopped = true;
  if (windows) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      // already gone
    }
  }
  await child.done;
}

async function main() {
  if (Number(process.versions.node.split(".")[0]) !== 22) {
    throw new Stop(`Node 22 is required, found ${process.versions.node}.`);
  }
  requireTool("docker", ["info"], "Docker is not available. Start Docker and try again.");
  requireTool("go", ["version"], "Go is not installed or not on PATH.");

  const envFile = path.join(root, ".env");
  const dotenvText = fs.existsSync(envFile) ? fs.readFileSync(envFile, "utf8") : "";
  const { webPort, apiPort, mailPort, apiEnv, webEnv } = settings(dotenvText, process.env);
  for (const port of [webPort, apiPort]) {
    if (!(await portFree(port))) {
      throw new Stop(`Port ${port} is in use. If the demo stack is running: docker compose down`);
    }
  }

  run("docker", ["compose", "up", "-d", "--wait", "postgres", "mailpit"]);
  run("docker", ["compose", "run", "--rm", "migrate", "up"]);
  if (!fs.existsSync(path.join(frontend, "node_modules"))) {
    run("npm ci", [], { cwd: frontend, shell: true });
  }

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "relay-dev-"));
  let api, web, build, timer;
  let builds = 0;
  let building = false;
  let changed = false;
  let stopping = false;

  async function shutdown(code) {
    if (stopping) return;
    stopping = true;
    clearTimeout(timer);
    await Promise.all([...running].map(stop));
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    process.exit(code);
  }
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => shutdown(0));

  async function rebuild() {
    if (building) {
      changed = true;
      return;
    }
    building = true;
    do {
      changed = false;
      // A new name each time: Windows locks a running executable.
      const binary = path.join(temp, `api-${++builds}${windows ? ".exe" : ""}`);
      build = start("api", "go", ["build", "-o", binary, "./cmd/api"], { cwd: backend });
      const code = await build.done;
      if (stopping) return;
      if (code !== 0) {
        console.log("api | build failed; fix the error and save again");
        continue;
      }
      await stop(api);
      if (stopping) return;
      api = start("api", binary, [], { cwd: backend, env: { ...process.env, ...apiEnv } });
      const current = api;
      current.done.then((exit) => {
        if (!current.stopped && !stopping) console.log(`api | exited with code ${exit}; save a .go file to retry`);
      });
    } while (changed);
    building = false;
  }

  fs.watch(backend, { recursive: true }, (_event, file) => {
    if (!file || !isWatched(file)) return;
    clearTimeout(timer);
    timer = setTimeout(rebuild, 300);
  });

  await rebuild();
  if (stopping) return; // Ctrl+C during the first build
  web = start(
    "web",
    process.execPath,
    [path.join(frontend, "node_modules", "next", "dist", "bin", "next"), "dev", "-H", "127.0.0.1", "-p", String(webPort)],
    { cwd: frontend, env: { ...process.env, ...webEnv } },
    (line) => webLine(line, webPort),
  );
  web.done.then((code) => {
    if (!web.stopped && !stopping) {
      console.log(`web | exited with code ${code}`);
      shutdown(1);
    }
  });
  console.log(`\nApp: http://localhost:${webPort}   Email: http://localhost:${mailPort}   Ctrl+C stops.\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Stop ? error.message : error);
    process.exit(1);
  });
}
