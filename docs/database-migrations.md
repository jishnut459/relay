# Database migrations

Schema changes are versioned as paired files in `backend/db/migrations/`. Every migration must have an `.up.sql` and a matching `.down.sql` file with the same numeric prefix.

## Local workflow

Start PostgreSQL:

```sh
docker compose up -d postgres
```

Apply all pending migrations:

```sh
make migrate-up
```

Roll back the newest migration:

```sh
make migrate-down
```

The migration command uses the Compose `migrate` tools profile and the same database credentials as the local stack. Re-run `make migrate-up` after a rollback to restore the schema.

## sqlc

SQL queries live in `backend/db/queries/` and must scope tenant-owned rows by `workspace_id`. Regenerate the pgx/v5 query package after changing migrations or queries:

```sh
make sqlc-generate
```

CI runs `sqlc generate`, compiles the Go backend, and applies, rolls back, and reapplies the migrations against the Compose PostgreSQL service.
