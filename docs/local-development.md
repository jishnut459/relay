# Local development

## Prerequisites
- Docker with Compose v2, running
- Go 1.25.3
- Node 22 and npm 11.6.1

## Start
```sh
node scripts/dev.mjs
```

The script:

1. Checks Docker, Go, Node and that the app and API ports are free.
2. Starts PostgreSQL and Mailpit with Compose and applies migrations.
3. Builds and runs the API on `127.0.0.1:8080`, rebuilding when a `.go`, `go.mod` or `go.sum` file changes.
4. Runs `npm ci` if `frontend/node_modules` is missing, then `next dev` on `127.0.0.1:3000`.

Log lines start with `api |` or `web |`. The API runs the River workers itself.
After pulling changes to `frontend/package-lock.json`, run `npm ci` in `frontend/`.

## Settings
No file is required. To change a default, copy `.env.example` to `.env`. The script
reads the ports (`FRONTEND_PORT`, `API_PORT`, `POSTGRES_PORT`, `SMTP_PORT`,
`MAIL_PORT`), the `POSTGRES_*` values and `SMTP_FROM`. Variables set in your shell
win over `.env`. Keep `POSTGRES_PASSWORD` to letters, digits, `-` and `_`, because
Compose places it in a database URL without encoding.

See [configuration](configuration.md) for what each API variable does.

## Stop and reset
`Ctrl+C` stops the API and frontend. PostgreSQL and Mailpit keep running.

```sh
docker compose down
```

This stops them and keeps your data. `docker compose down -v` **deletes the local database**.

## Switching branches
All branches share one local database. Finish and merge one feature before starting
the next. Reset with `docker compose down -v`, which **deletes the local database**,
if you abandon a branch that added a migration, or go back to a branch that is older
than the database.

## Troubleshooting
- **Port is in use:** the demo stack or an earlier run is still up. Run `docker compose down`, or change the port in `.env`.
- **Docker is not available:** start Docker and wait until `docker info` succeeds.
- **API build failed:** fix the error and save; the previous API keeps running until then.
- **Password authentication failed:** the database volume was created with a different password. Restore that password, or reset with `docker compose down -v`.

## Demo stack
`docker compose up --build -d` runs production builds of everything in Docker, with no
reload. The optional `worker` profile adds another worker process:
`docker compose --profile worker up --build -d`.

All published ports bind to localhost. The default password is for local use only.
Production deployments need separate secrets, TLS and hardening. See the
[local MVP guide](local-mvp.md) for the demo journey, tests and recovery.
