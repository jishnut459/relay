# Local development with Docker Compose

## Prerequisites
- Docker Engine with Compose v2

## Start
1. Copy `.env.example` to `.env` and set a unique PostgreSQL password.
2. Run `docker compose up --build -d`.
3. Open http://localhost:3000 for the frontend.
4. Check http://localhost:8080/healthz for the API health endpoint.
5. Run `docker compose ps` to inspect service health.
6. Stop with `docker compose down`. **Do not** add `-v` unless you intend to delete local database data.

The PostgreSQL database is currently provisioned but not yet used by the application. Database migrations are tracked in issue #3. The worker is a scaffold that exits immediately; it is available only through `docker compose --profile worker run --rm worker` until jobs are implemented.

All published ports bind to localhost. The default password is for local use only. Production deployments need separate secrets, TLS and hardening.

## Validate
```sh
docker compose config
docker compose up --build -d
curl -fsS http://localhost:8080/healthz
docker compose ps
```
