import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { settings, isWatched, portFree, webLine } from "./dev.mjs";

test("defaults need no .env", () => {
  const s = settings("", {});
  assert.equal(s.webPort, 3000);
  assert.equal(s.apiPort, 8080);
  assert.equal(s.apiEnv.APP_ENV, "local");
  assert.equal(s.apiEnv.API_ADDR, "127.0.0.1:8080");
  assert.equal(s.apiEnv.APP_ORIGIN, "http://localhost:3000");
  assert.equal(s.apiEnv.SMTP_ADDR, "localhost:1025");
  assert.equal(s.apiEnv.META_APP_SECRET, "local-webhook-test-secret");
  assert.equal(s.apiEnv.META_VERIFY_TOKEN, "local-webhook-verify-token");
  assert.equal(s.apiEnv.DATABASE_URL, "postgres://whatsapp:localdev_only_change_me@localhost:5432/whatsapp?sslmode=disable");
  assert.equal(s.webEnv.API_INTERNAL_URL, "http://127.0.0.1:8080");
});

test(".env overrides defaults, shell overrides .env", () => {
  const s = settings("API_PORT=9000\nFRONTEND_PORT=4000\nSMTP_PORT=2025\n", { API_PORT: "9100" });
  assert.equal(s.apiPort, 9100);
  assert.equal(s.webPort, 4000);
  assert.equal(s.apiEnv.APP_ORIGIN, "http://localhost:4000");
  assert.equal(s.apiEnv.SMTP_ADDR, "localhost:2025");
});

test("password is URL encoded", () => {
  const s = settings("POSTGRES_PASSWORD=a@b:c/d\n", {});
  assert.equal(new URL(s.apiEnv.DATABASE_URL).password, "a%40b%3Ac%2Fd");
});

test("watches Go sources only", () => {
  assert.ok(isWatched("internal/support/config.go"));
  assert.ok(isWatched("go.mod"));
  assert.ok(isWatched("go.sum"));
  assert.ok(!isWatched("internal/support/notes.md"));
  assert.ok(!isWatched("db/migrations/000001_init.up.sql"));
});

test("detects a busy port", async () => {
  const server = net.createServer().listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const { port } = server.address();
  assert.equal(await portFree(port), false);
  await new Promise((r) => server.close(r));
  assert.equal(await portFree(port), true);
});

test("shows the origin that sign-in accepts", () => {
  assert.equal(webLine("- Local:        http://127.0.0.1:3000", 3000), "- Local:        http://localhost:3000");
  assert.equal(webLine("proxy to http://127.0.0.1:8080", 3000), "proxy to http://127.0.0.1:8080");
});
