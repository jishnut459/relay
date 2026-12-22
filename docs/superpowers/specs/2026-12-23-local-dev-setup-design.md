# Local development setup and README rewrite

## Intent
The README implies a local development setup that does not exist. `docker compose up`
runs production builds with no reload, and the `make` targets load no environment.
Fix the setup first, then write a README that describes it.

## Goals
- One command, `node scripts/dev.mjs`, on Windows, macOS and Linux.
- A fresh clone works without creating or editing any file.
- A README whose every command has been run.

## Non-goals
- No new dependencies.
- No change to the production, staging or demo stacks, apart from the SMTP port below.
- No application code changes.

## Approaches
1. **Node script (chosen).** Docker runs Postgres and Mailpit; API and frontend run
   on the host. One command, matches existing `.mjs` scripts. Costs a script to maintain.
2. **Hot reload inside Docker.** Needs only Docker, but file watching on Windows mounts
   is slow or unreliable.
3. **Env file and two terminals.** Least code, but manual API restarts.

## Script behaviour
1. Check that Docker, Go and Node are available; stop with a clear message if not.
2. Stop with a clear message if port 3000 or 8080 is in use (usually the demo stack).
3. `docker compose up -d --wait postgres mailpit`, then `docker compose run --rm migrate up`.
4. API environment: `APP_ENV=local`, `APP_ORIGIN`, `DATABASE_URL`, `SMTP_ADDR=localhost:1025`
   and the local webhook test values from `compose.yaml`. Ports and Postgres settings come
   from `.env` if present. Variables already set in the shell win.
5. Build the API to a temporary folder and run it. When a `.go` file, `go.mod` or `go.sum`
   changes, rebuild and restart. A failed build keeps the old API running and prints the error.
6. Run `npm ci` in `frontend/` if `node_modules` is missing, then `next dev`.
7. Prefix log lines with `api` or `web`. `Ctrl+C` stops both; Postgres and Mailpit keep running.
8. New migrations apply on the next start of the script.

`compose.yaml` publishes Mailpit SMTP on `127.0.0.1:${SMTP_PORT:-1025}`.

## README outline
1. What it is and current status.
2. Features, short.
3. Develop locally: prerequisites, the command, URLs, try the simulator, stop and reset.
4. Run the demo stack with Docker only.
5. Tests and checks.
6. Architecture and project layout.
7. Deployment and documentation links.

## Other docs
- `docs/local-development.md` becomes the detail page: script behaviour, troubleshooting,
  database reset.
- `docs/local-mvp.md` loses its duplicate setup commands. Feature notes stay.

## Verification
Run the script from a clean state on Windows; sign up, send a simulated message, receive
an invite in Mailpit, edit a `.go` and a `.tsx` file and see both reload, `Ctrl+C` leaves no
process on 3000 or 8080. Run `docker compose config --quiet` and the demo stack health check.
