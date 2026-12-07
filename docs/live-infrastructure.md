# Live Meta infrastructure

This is an independent single-host Docker Compose environment for HTTPS staging
and eventual live-account acceptance. It can start without a Meta business account.
It does not certify production readiness, implement hosted Embedded Signup, or
replace real Meta acceptance. Nothing is deployed by committing these files.

## Topology and isolation

```mermaid
flowchart LR
  Browser[Browser] --> TLS[Caddy HTTPS]
  Meta[Meta webhooks] --> TLS
  TLS --> Web[Next.js same-origin API proxy]
  TLS --> API[Go API and embedded River workers]
  Web --> API
  API --> DB[(PostgreSQL 17)]
  Worker[Additional River worker] --> DB
  Worker --> Graph[Official Meta Graph API]
  API --> Graph
  API --> Mail[Private SMTP relay or acceptance capture]
  Backup[Host encrypted backup command] --> DB
```

`deploy/compose.live.yaml` is standalone. **Never combine it with `compose.yaml`.**
The default `whatsapp-live` project has separate databases, certificates and
credentials from `whatsapp-saas`. Choose a distinct `LIVE_PROJECT` for each
environment and keep each checkout/configuration independent. Never reuse the local
demo volume, credentials or encryption key. Changing the project name creates new
volumes; it does not migrate data.

Only Caddy publishes ports 80/443. API, frontend, PostgreSQL, workers and mail
capture have no host ports. `/webhooks/meta` and `/healthz` go to Go; other requests
go to Next.js. SSE is flushed through both proxies. Caddy manages HTTPS certificates
and renewal. Its data/config volumes must survive upgrades. No access log records
webhook verification queries. Backend containers run as an unprivileged UID with
a read-only root filesystem and no Linux capabilities. Logs rotate at 10 MiB x 3
per service; this is not a centralized monitoring system.

## Prepare without credentials

Requirements: Linux Docker host, Docker Compose **2.24.4+** (smoke override uses
`!override`), Node 22, sufficient disk for PostgreSQL, images and backups. Public
startup also needs a DNS hostname pointing at that host, reachable TCP 80/443 and
a trusted mail relay for real users. No paid service is required for local smoke.

### Verify the staging host before deploying

For [#129](https://github.com/jishnut459/whatsapp-saas/issues/129), assign an
operator to an authorized Linux host and point the staging hostname at it.
Check these prerequisites on the host:

```sh
uname -s
docker info --format '{{.OSType}}'
docker compose version --short
node --version
df -h .
docker info --format '{{.DockerRootDir}}'
```

Check free space on the filesystem that holds Docker data as well as the
checkout and backup destination if they use different filesystems. Confirm
that no existing service conflicts with the planned HTTP and HTTPS listeners.
From outside the host's network, resolve the staging hostname and verify that
its published IPv4 and IPv6 addresses reach ports 80 and 443 when listeners
are available. Verify both address families if both are published. An unused
port with no listener cannot demonstrate public reachability.

Record the staging hostname, operator, observation time (UTC), component
versions, DNS and port results, and who controls access to `deploy/state` in
the private environment handoff. The operator should restrict the state
directory before storing any secrets. The deployed HTTPS stack, owner login
and backup restore are verified separately in
[#130](https://github.com/jishnut459/whatsapp-saas/issues/130).

### Initialize the staging environment

From the repository root:

```sh
node scripts/live.mjs init
```

This creates ignored `deploy/.env.live` and `deploy/state/secrets/`, with independent
random database password, credential-encryption key, webhook verification token and
backup-encryption key. The Meta app-secret and SMTP password files start empty. Initialization refuses
to overwrite an existing environment. A partially failed initialization must be
inspected and recovered manually; do not delete or regenerate keys for an existing
database. No services start and no values print.

Edit `deploy/.env.live`:

- Set `APP_DOMAIN` to the public DNS hostname **without scheme, port or path**.
- Set a unique `LIVE_PROJECT`; keep it stable for that environment.
- Use `APP_RELEASE` for an immutable release identifier when building an upgrade.
- Leave `META_GRAPH_VERSION` empty until checking a supported version in Meta docs.
- Configure `META_APP_ID` and `META_EMBEDDED_SIGNUP_CONFIG_ID` for guided signup
  after completing the [Meta app prerequisites](meta-setup.md#embedded-signup-v4-prerequisites).
- Default `SMTP_MODE=capture` and `SMTP_ADDR=mailpit:1025` capture email privately,
  with no outbound delivery. Configure real delivery as described below before
  inviting customers.

The generated secrets directory is mode 0700 on POSIX hosts. App secret files are
0644 inside it so Docker bind-mounted secrets can be read by unprivileged containers;
Compose cannot remap bind-file ownership. The host-only backup key is 0600. Apply
equivalent owner-only directory ACLs on Windows. Compose file secrets are mounted
files, not an encrypted secret store. Keep the host/disk and escrowed copies secure.

```sh
node scripts/live.mjs config
node scripts/live.mjs up
node scripts/live.mjs status
```

Use `config` through the wrapper to avoid printing resolved configuration. API and
worker load `DATABASE_URL_FILE`, `CREDENTIAL_KEY_FILE`, `META_APP_SECRET_FILE` and
`META_VERIFY_TOKEN_FILE`; conflicting direct variables fail startup. Missing,
oversized or multiline secret files fail with a redacted error. The same secrets
are mounted to both processes. `SMTP_PASSWORD_FILE` is loaded only by the API,
which sends invitations and password-reset emails; the worker never receives this
secret. API starts embedded workers; the additional worker
shares River's durable queue and starts after API readiness. No fake endpoints are
registered in this environment. Missing Meta configuration leaves the owner/admin
readiness checklist incomplete and blocks connecting live credentials, while
authentication and workspaces remain usable.

## Configure email delivery

New installations already have an empty `deploy/state/secrets/smtp_password`.
For a stack initialized before this file was introduced, run:

```sh
node scripts/live.mjs prepare-mail
```

This adds only the missing file and preserves existing credentials and database
keys. Do not rerun initialization or delete state to upgrade.

Set these values in ignored `deploy/.env.live`:

| Setting | Real-delivery example / behavior |
|---|---|
| SMTP_ADDR | `smtp.your-provider.example:587`, or the provider's implicit-TLS port |
| SMTP_MODE | `starttls` requires STARTTLS; `tls` starts TLS immediately (commonly port 465) |
| SMTP_FROM | A verified sender, e.g. `Support Team <help@your-domain.example>` |
| SMTP_USERNAME | Provider's SMTP username; leave empty only for a TLS relay that requires no authentication |
| SMTP_PASSWORD_FILE | Compose mounts `state/secrets/smtp_password` into the API automatically |

Write the provider password as a single line in that ignored secret file, keeping
the host directory private. Username and password must both be set or both empty.
Credentials use SMTP AUTH PLAIN only after verified TLS. System certificate roots,
hostname verification and TLS 1.2 or newer are mandatory; there is no setting to
skip certificate verification or fall back to plaintext. Ensure the provider
supports AUTH PLAIN over TLS. A connection without STARTTLS or with an untrusted
certificate fails. Configure the provider's sender verification and domain
SPF/DKIM/DMARC requirements separately.

`capture` accepts only the private `mailpit:1025` address without credentials.
`none` allows unauthenticated plaintext only in explicit local/test mode. Invalid
live mail configuration prevents API startup. Each send has a 15-second deadline
and respects request cancellation. Errors identify the failed stage without
including raw relay responses, passwords or recovery links. SMTP acceptance is
not proof of delivery to the inbox; there is no email delivery/retry queue yet.
Password-reset delivery failures return a generic service-unavailable error;
inspect the mail provider and retry the request. Invitations also return an error
on delivery failure.

After editing config or secret files, recreate the API to reload them:

```sh
docker compose --env-file deploy/.env.live -f deploy/compose.live.yaml up -d --force-recreate api
```

Test an invitation and a password reset with a mailbox you control, confirm sender
and HTTPS link origin, accept each once, then verify expired/reused links fail.
Local TLS/authentication fixtures and Mailpit checks require no provider account;
external provider acceptance, spam placement and real inbox delivery remain an
operator acceptance check. To roll back to capture, restore `SMTP_MODE=capture`,
`SMTP_ADDR=mailpit:1025`, clear username/password and recreate the API. No schema
migration or database rollback is required. Never expose Mailpit to customers.

## Connect when credentials arrive

1. Configure the Meta app, account, phone and required permissions using
   [Meta setup](meta-setup.md). Hosted Embedded Signup is still pending.
2. Put the actual app secret in `deploy/state/secrets/meta_app_secret` as one line.
   Keep the generated verification token and encryption key. Set an explicitly
   supported `META_GRAPH_VERSION` in the env file.
3. Force-recreate API and worker using the command below. A process reads secret
   files only at startup. Do not rely on editing a mounted file alone.
4. Configure `https://YOUR_DOMAIN/webhooks/meta` with the verification token and
   subscribe to messages in Meta. Caddy forwards raw signed bodies to the API.
5. Register/sign in over HTTPS, create a workspace and connect phone/WABA/token in
   Workspace. The backend verifies phone ownership and subscription before saving
   encrypted credentials. Never put the account token in Compose or Git.
6. Execute the [live acceptance checklist](meta-setup.md#live-acceptance-still-required)
   with allowlisted recipients. Configuration readiness and health are not evidence
   of delivered messages, valid app permissions or completed account approval.

When applying configuration or replacing an image, `up --build` may reuse an
unchanged container. To force a secret reload, run:

```sh
docker compose --env-file deploy/.env.live -f deploy/compose.live.yaml up -d --force-recreate api worker
```

## Backups and restore drills

```sh
node scripts/live.mjs backup
node scripts/live.mjs restore-drill deploy/state/backups/ARCHIVE.dump.enc
```

Backup streams PostgreSQL's consistent custom-format dump directly into AES-256-GCM
encryption. No plaintext dump is written during backup. Output is owner-readable
under ignored `deploy/state/backups/`. Failed dumps remove partial archives. Each
archive has a random nonce and authenticated header. The key is host-only and never
mounted into application containers. **Copy archives off-host and escrow both
`backup_key` and `credential_key` separately.** Losing either key prevents full
recovery of the corresponding data. Backups contain sensitive customer data.

The restore drill authenticates the full archive before sending it to PostgreSQL,
creates a randomly named `restore_drill_*` database, restores in one transaction,
checks product/queue/schema tables, and drops only that generated database. It never
restores into the application's database. A temporary plaintext archive is created
in the protected state directory and removed in `finally`; after host/process
failure, inspect for leftover `restore_drill_*.dump` and databases. No worker runs
against the drill database, so restored jobs cannot send messages. This tests
archive readability, not external Meta delivery or credential decryption.

For scheduled backups, use the supplied `deploy/systemd/` service/timer on a Linux
host. Adjust user, checkout and Node path before installing. The timer runs daily;
run a restore drill regularly and alert on failed units. Retention and encrypted
off-host transfer must be configured for the chosen storage destination; the script
does not silently delete archives. Monitor free disk space.

After adapting those paths, install both files under `/etc/systemd/system/`, run
`systemctl daemon-reload`, then `systemctl enable --now whatsapp-backup.timer`.
Check `systemctl list-timers whatsapp-backup.timer` and run
`systemctl start whatsapp-backup.service` once to verify the host installation.
These are operator commands, not actions performed by the repository scripts.

For a real disaster restore, first isolate the replacement host from Meta egress,
stop API/workers/proxy, preserve the old database and keys, and restore an
authenticated archive into a **new** database. Verify schema version, records and
credential decryption, then review pending/ambiguous sends before starting workers.
Never blindly replay restored send jobs: an external send may already have happened
after the backup. Promote the replacement only after that review. Database rollback
is not equivalent to reverting an application image.

## Upgrade, health and recovery

For staging, use the [pull-only deployment and rollback runbook](staging-deploy.md).
The build-based commands below apply to installations using local image builds.

Before an upgrade, take an encrypted backup, run a restore drill and record the
current commit, release identifier and schema version. Build the next release from
a reviewed commit. For this single-host deployment, stop services with `down`
before running `up` so old API/workers cannot use a schema while it is migrating.
This requires a maintenance window. Migrations run before API startup. Check `/healthz`, secure login,
workspace readiness, worker logs and the inbox SSE stream. When migrations are not
backward compatible, a prior application image alone is insufficient rollback;
use a separately validated database restore. Do not run migration down commands on
an active database or promise rollback after irreversible data changes.

```sh
node scripts/live.mjs logs api
node scripts/live.mjs logs worker
node scripts/live.mjs down
```

`down` preserves every named volume. The script exposes no volume-deletion command.
`/healthz` checks API/database reachability, not provider health, queue progress or
email delivery. Monitor River queue age/discarded jobs and container restarts, and
alert on disk, certificate, backup and database failures. Central alerts, off-host
storage, retention, worker heartbeat monitoring and a full production security
review remain deployment-specific work. Preserve `credential_key` when rotating a
Meta token through Workspace; rotating that key needs a re-encryption migration.

## Credential-free verification

The smoke override uses the **same live stack**, Caddy's automatic internal CA for
`localhost`, and loopback ports 18080/18443. Use a fresh isolated checkout/config:

```sh
node scripts/live.mjs init
# Set APP_DOMAIN=localhost and LIVE_PROJECT=whatsapp-live-smoke in deploy/.env.live
LIVE_SMOKE=1 node scripts/live.mjs up
node scripts/live-smoke.mjs
LIVE_SMOKE=1 node scripts/live.mjs backup
LIVE_SMOKE=1 node scripts/live.mjs restore-drill deploy/state/backups/ARCHIVE.dump.enc
LIVE_SMOKE=1 node scripts/live.mjs down
```

On PowerShell set `$env:LIVE_SMOKE='1'` first. Only this fixed-loopback smoke client
accepts the internal certificate. Normal application/provider TLS verification stays
enabled. The smoke checks HTTPS, secure cookies, CSRF, session revocation, incomplete
Meta readiness, absence of the simulator, unsigned-webhook rejection and SSE flush.
It also checks configured sender and HTTPS invitation/reset links using private
Mailpit, then consumes the reset token. SMTP unit fixtures separately verify
STARTTLS/implicit TLS authentication, certificate/downgrade rejection and timeouts.
It cannot demonstrate Meta challenge validation, actual signed inbound events, live
delivery, media/template eligibility or account approval. CI also checks encrypted
archive corruption/failure handling and performs an actual disposable restore.

References: [Caddy HTTPS](https://caddyserver.com/docs/automatic-https),
[Caddy proxy streaming](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy),
[Compose secrets](https://docs.docker.com/compose/how-tos/use-secrets/),
[PostgreSQL restore](https://www.postgresql.org/docs/17/app-pgrestore.html).
