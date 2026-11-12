import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { appendFile, open, rm, stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";

const magic = Buffer.from("WASAAS01");
const headerSize = magic.length + 12;

export async function encryptBackup(source, target, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const header = Buffer.concat([magic, iv]);
  cipher.setAAD(header);
  const output = createWriteStream(target, { flags: "wx", mode: 0o600 });
  let created = false;
  output.once("open", () => {
    created = true;
  });
  try {
    output.write(header);
    await pipeline(source, cipher, output);
    await appendFile(target, cipher.getAuthTag());
  } catch (error) {
    if (created) await rm(target, { force: true });
    throw error;
  }
}

// Decrypt to a temporary archive and authenticate it completely before pg_restore
// sees any bytes. Unauthenticated streaming into a database would be unsafe.
export async function decryptBackup(source, target, key) {
  const size = (await stat(source)).size;
  if (size < headerSize + 16) throw new Error("Invalid backup archive");
  const file = await open(source, "r");
  const header = Buffer.alloc(headerSize),
    tag = Buffer.alloc(16);
  try {
    await file.read(header, 0, header.length, 0);
    await file.read(tag, 0, tag.length, size - tag.length);
  } finally {
    await file.close();
  }
  if (!header.subarray(0, magic.length).equals(magic))
    throw new Error("Invalid backup archive");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    header.subarray(magic.length),
  );
  decipher.setAAD(header);
  decipher.setAuthTag(tag);
  const output = createWriteStream(target, { flags: "wx", mode: 0o600 });
  let created = false;
  output.once("open", () => {
    created = true;
  });
  try {
    await pipeline(
      createReadStream(source, { start: headerSize, end: size - 17 }),
      decipher,
      output,
    );
  } catch {
    if (created) await rm(target, { force: true });
    throw new Error("Backup authentication failed; restore was not started");
  }
}
