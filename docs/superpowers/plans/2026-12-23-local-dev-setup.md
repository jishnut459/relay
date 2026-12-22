# Local Dev Setup and README Rewrite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `node scripts/dev.mjs` starts a reloading local dev environment, and the README describes it accurately.

**Architecture:** One Node script starts Postgres and Mailpit through the existing Compose file, builds and runs the Go API on the host, and runs `next dev`. Pure helpers are exported and unit tested; process handling is verified by running it.

**Tech Stack:** Node 22 built-ins only, Docker Compose v2, Go 1.25.3, Next.js 15.

**Spec:** `docs/superpowers/specs/2026-12-23-local-dev-setup-design.md`

## Global Constraints

- Works on Windows, macOS and Linux. No new dependencies. No `make`, no bash.
- No application code changes. No change to `deploy/`.
- A fresh clone works without creating or editing any file.
- The API listens on `127.0.0.1` only (`API_ADDR=127.0.0.1:<port>`), and `next dev` runs with `-H 127.0.0.1`. The simulator uses public test secrets, so neither may be reachable from the network.
- Branch `chore/local-dev-setup`. PR uses no `Closes #`. Keep it draft until verification is done.

## Review Focus

- Demo stack already running: clear message naming the busy port, exit 1, nothing started.
- Go compile error while running: old API keeps serving, error printed, next save retries.
- `Ctrl+C` on Windows: no process left on 3000 or 8080, temporary folder removed.
- `.env` with a custom `POSTGRES_PASSWORD` containing `@`, `:` or `/`: `DATABASE_URL` still parses.
- Docker installed but not running: clear message, not a stack trace.

---

### Task 1: Dev script

**Files:**
- Create: `scripts/dev.mjs`, `scripts/dev.test.mjs`
- Modify: `compose.yaml` (mailpit ports), `.env.example`, `.github/workflows/verify.yml` (beside `node --test scripts/live-backup.test.mjs`)

**Interfaces (exports of `scripts/dev.mjs`; the script runs only when it is the entry point):**
- `settings(dotenvText: string, shellEnv: object) -> { webPort, apiPort, apiEnv, webEnv }`
- `isWatched(relativePath: string) -> boolean`
- `portFree(port: number) -> Promise<boolean>`

- [ ] **Step 1: Write the failing tests** in `scripts/dev.test.mjs`

```js
import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { settings, isWatched, portFree } from "./dev.mjs";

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
```

- [ ] **Step 2:** Run `node --test scripts/dev.test.mjs`. Expected: FAIL, cannot find `dev.mjs`.
- [ ] **Step 3: Implement `scripts/dev.mjs`.** Follow "Script behaviour" steps 1-8 in the spec. Decisions:
  - Parse `.env` with `util.parseEnv`. Resolve all paths from the script location, not the current folder.
  - Preflight: `docker info`, `go version`, Node major 22. `portFree` for both ports before starting anything.
  - Spawn the built binary directly (not `go run`). Each build gets a new filename in `fs.mkdtemp(os.tmpdir())`, because Windows locks a running exe.
  - `fs.watch(backend, { recursive: true })`, debounced 300 ms. Never run two builds at once; a change during a build queues one more.
  - `npm ci` uses `shell: true` (Windows `npm.cmd`). Start Next as `node node_modules/next/dist/bin/next dev -H 127.0.0.1 -p <webPort>`.
  - Stop with `taskkill /pid <pid> /T /F` on win32, else kill the detached process group. If the API or web process exits by itself, report it; web exit stops the script, API exit waits for the next change.
- [ ] **Step 4:** Run `node --test scripts/dev.test.mjs`. Expected: PASS, 5 tests.
- [ ] **Step 5:** Publish `127.0.0.1:${SMTP_PORT:-1025}:1025` on mailpit, add `SMTP_PORT=1025` to `.env.example`, add the test command to `verify.yml`. Run `docker compose config --quiet`; expected: no output.
- [ ] **Step 6: Run it for real** on Windows, from a state with no `.env` and no `frontend/node_modules`:
  - Sign up, connect simulated WhatsApp, simulate a message, reply.
  - Invite an agent; the mail appears at `http://localhost:8025`.
  - Edit a `.go` file and a `.tsx` file; both reload. Introduce a Go syntax error; old API still answers `/healthz`.
  - Start a second copy; it reports the busy port and exits.
  - `Ctrl+C`; nothing listens on 3000 or 8080.
  - Revert the test edits.
- [ ] **Step 7: Commit** `feat: add one-command local development script`

### Task 2: README and docs

**Files:**
- Modify: `README.md`, `docs/local-development.md`, `docs/local-mvp.md`, `Makefile`

**Interfaces:**
- Consumes: `node scripts/dev.mjs`, ports 3000, 8080, 8025, 1025, 5432.

- [ ] **Step 1:** Rewrite `README.md` in the spec's "README outline" order. Keep the existing status note, features and architecture diagram where still accurate. Prerequisites: Docker with Compose v2, Go 1.25.3, Node 22.20.0, npm 11.6.1. Say plainly that the Compose stack is a demo with no reload.
- [ ] **Step 2:** Rewrite `docs/local-development.md`: what the script does, `.env` overrides, busy ports, applying migrations, `docker compose down` versus `down -v` (deletes the database), running the optional worker.
- [ ] **Step 3:** In `docs/local-mvp.md`, replace the opening setup commands and the "Development" commands with a link to `local-development.md`. Keep test instructions and feature notes.
- [ ] **Step 4:** In `Makefile`, replace `api` and `frontend-dev` with one `dev` target running `node scripts/dev.mjs`. Keep the rest. Remove `make api` mentions from docs.
- [ ] **Step 5: Verify every command.** Run each README command and record the result. `docker compose up --build -d`, then `curl -fsS http://localhost:8080/healthz` returns `{"status":"ok"}` and port 3000 answers. Every relative link resolves to a file.
- [ ] **Step 6:** Run `go test ./...`, `go vet ./...` in `backend/`; `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` in `frontend/`.
- [ ] **Step 7: Commit** `docs: rewrite README around the local dev setup`, push, open a draft PR.
