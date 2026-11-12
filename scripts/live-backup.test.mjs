import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, writeFile, rm, access } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { decryptBackup, encryptBackup } from "./live-backup.mjs";

test("encrypted backup roundtrips and detects corruption before restoring", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "whatsapp-backup-"));
  try {
    const key = randomBytes(32),
      data = Buffer.from("PGDMP database and credential data");
    const archive = path.join(dir, "backup.enc"),
      plain = path.join(dir, "plain");
    await encryptBackup(Readable.from(data), archive, key);
    const encrypted = await readFile(archive);
    assert.equal(encrypted.includes(data), false);
    await decryptBackup(archive, plain, key);
    assert.deepEqual(await readFile(plain), data);
    await assert.rejects(
      decryptBackup(archive, path.join(dir, "wrong-key"), randomBytes(32)),
      /authentication failed/,
    );
    encrypted[25] ^= 1;
    await writeFile(archive, encrypted);
    const corrupt = path.join(dir, "corrupt");
    await assert.rejects(
      decryptBackup(archive, corrupt, key),
      /authentication failed/,
    );
    await assert.rejects(access(corrupt));
    assert.deepEqual(await readFile(plain), data);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("backup failures remove partial archives and never overwrite files", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "whatsapp-backup-"));
  try {
    const archive = path.join(dir, "backup"),
      key = randomBytes(32);
    const broken = Readable.from(
      (async function* () {
        yield "partial";
        throw new Error("dump failed");
      })(),
    );
    await assert.rejects(encryptBackup(broken, archive, key));
    await assert.rejects(access(archive));
    await writeFile(archive, "preserved");
    await assert.rejects(encryptBackup(Readable.from("new"), archive, key));
    assert.equal(await readFile(archive, "utf8"), "preserved");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
