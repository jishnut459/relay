# WhatsApp SaaS (Relay)

A multi-tenant, shared-inbox customer support app for businesses on the official WhatsApp Business Platform. The product UI is called **Relay**.

Each business gets its own workspace, connects its own WhatsApp Business Account (WABA) and pays Meta messaging charges directly. You can run the whole support journey locally with a built-in simulator, with no Meta account or credentials.

> **Status:** the features below are built and exercised against the simulator and mocked Meta responses. Acceptance with a real Meta business account is still pending, and the project is not certified for production use.

## Features

**Shared inbox**

- Conversations with assignment, read/unread, close and reopen, and an activity timeline
- Private notes and tags
- PNG, JPEG and PDF attachments up to 5 MiB
- Quick replies with `/` search and variables such as `{{name}}`
- Live updates over Server-Sent Events

**WhatsApp**

- Meta Embedded Signup v5, for a dedicated number or an eligible WhatsApp Business app number (Coexistence)
- Manual connection for a number already registered with Cloud API
- Utility template drafts, submission and review status, plus sending approved text templates
- Enforcement of the 24-hour customer service window
- Delivery states, retries and manual resolution of uncertain sends

**Team and workspace**

- Email signup, password reset and invitations
- Owner, admin and agent roles, and teams
- Automatic routing of inbound conversations by team policy
- Working hours and offline status per teammate; agents see only chats assigned to them
- Agent performance reports
- Guided, resumable onboarding

**Planned, not available yet:** automations and chatbots, broadcast campaigns, contacts management, billing, commerce integrations and additional channels.

## Develop locally

You need Docker with Compose v2, Go 1.25.3, Node 22 (22.20.0 is pinned) and npm 11.6.1.

```sh
git clone https://github.com/jishnut459/whatsapp-saas.git
cd whatsapp-saas
node scripts/dev.mjs
```

The script starts PostgreSQL and Mailpit in Docker, applies migrations, then runs the API and the frontend on your machine. You do not need a `.env` file.

| Service | URL |
|---|---|
| App | http://localhost:3000 |
| API health check | http://localhost:8080/healthz |
| Captured email (Mailpit) | http://localhost:8025 |

- A frontend change reloads in the browser.
- A `.go`, `go.mod` or `go.sum` change rebuilds and restarts the API. If the build fails, the previous API keeps running.
- A new migration applies the next time you start the script.
- `Ctrl+C` stops the API and frontend. PostgreSQL and Mailpit keep running until `docker compose down`. Adding `-v` deletes your local database.

Then try the simulator:

1. Create an account: enter your email, open the verification email in Mailpit and set a password (at least 8 characters with an uppercase letter, a lowercase letter and a number, and no character three times in a row). Then create a workspace.
2. Follow **Set up your WhatsApp inbox** and connect simulated WhatsApp.
3. Use **Simulate message**, open the conversation and reply.
4. Invite an agent and open the invitation from Mailpit in a separate browser profile.

The [local development guide](docs/local-development.md) covers settings and troubleshooting. The [local MVP guide](docs/local-mvp.md) has the full walkthrough, including simulated failures and templates.

The default credentials are for local development only, and all ports bind to loopback. Never put real Meta credentials in the local `.env` or Compose stack.

## Run the demo stack

To try the app with only Docker installed:

```sh
docker compose up --build -d
```

This serves the same URLs from production builds. It does not reload on code changes, so rebuild after an edit. Stop it with `docker compose down` before you run the development script, because both use ports 3000 and 8080.

## Tests and checks

```sh
# repository root
node --test scripts/dev.test.mjs

# backend/
go test ./...
go vet ./...

# frontend/
npm ci
npm test
npm run typecheck
npm run lint
npm run build
npx playwright install chromium
npm run test:e2e   # needs the demo stack running
```

Database integration tests are skipped unless `TEST_DATABASE_URL` is set; see the [local MVP guide](docs/local-mvp.md#development-and-verification).

Helpful targets, if you have `make`: `make dev`, `make migrate-up`, `make migrate-down`, `make sqlc-generate`.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, Base UI, shadcn/ui |
| Backend | Go 1.25 (`net/http`), pgx |
| Database and jobs | PostgreSQL 17, River |
| Testing | Go tests, Node test runner, Playwright |
| Deployment | Docker Compose, Caddy, GitHub Actions |

## Architecture

```mermaid
flowchart LR
  Browser["Browser"] -->|same-origin cookie| Proxy["Next.js API proxy"]
  Proxy --> API["Go API"]
  Meta["Meta Cloud API"] -->|signed webhooks| API
  API <--> DB[("PostgreSQL<br/>data + River jobs")]
  Workers["River workers"] <--> DB
  Workers -->|live sends| Meta
  Workers -->|local mode| Fake["Simulator adapter"]
  API -->|invitations, resets| Mail["SMTP"]
```

The backend is a Go modular monolith. The API runs River workers itself, and an optional `worker` Compose profile adds another worker process.

- **Tenancy:** shared tables with explicit workspace ownership. Membership is checked on the server and queries are scoped by workspace ID. PostgreSQL row-level security is not used.
- **Reliability:** webhooks are signature-checked, stored before acknowledgement and deduplicated. Outbound messages are persisted before sending. A send with an unknown outcome is never resent automatically.
- **Secrets:** Meta access tokens are encrypted at rest with AES-GCM and never returned to the browser.

## Project structure

```text
backend/
  cmd/api, cmd/worker   entry points
  internal/identity     accounts, sessions, email
  internal/support      workspaces, WhatsApp, inbox, routing, templates
  db/migrations/        SQL migrations
frontend/
  app/                  pages and the API proxy route
  components/           inbox, onboarding, settings
  e2e/                  Playwright journeys
deploy/                 live and staging Compose, Caddy, systemd
scripts/                local development, live operations, backups
docs/                   guides and API contract
```

## Deployment

The live stack in [`deploy/compose.live.yaml`](deploy/compose.live.yaml) is separate from the local one: HTTPS through Caddy, private services, file-mounted secrets, encrypted backups and no simulator endpoints. Never combine it with `compose.yaml`.

- [Live infrastructure setup and recovery](docs/live-infrastructure.md)
- [Staging deployment](docs/staging-deploy.md), run manually from GitHub Actions
- [Meta app setup and live acceptance](docs/meta-setup.md)

Going live also needs external approvals: an eligible Meta app (Tech Provider or Solution Partner), the required permissions and a real email relay.

## Documentation

| Topic | Document |
|---|---|
| Local development | [docs/local-development.md](docs/local-development.md) |
| Local demo | [docs/local-mvp.md](docs/local-mvp.md) |
| Configuration | [docs/configuration.md](docs/configuration.md) |
| Proofread setup | [docs/proofread.md](docs/proofread.md) |
| API contract | [docs/openapi.yaml](docs/openapi.yaml) |
| Database migrations | [docs/database-migrations.md](docs/database-migrations.md) |
| Authentication | [docs/authentication.md](docs/authentication.md) |
| WhatsApp templates | [docs/whatsapp-templates.md](docs/whatsapp-templates.md) |
| UI design | [docs/ui-design.md](docs/ui-design.md) |
| Backlog | [docs/BACKLOG.md](docs/BACKLOG.md) and [GitHub issues](https://github.com/jishnut459/whatsapp-saas/issues) |

## Contributing

Work on a focused branch and open a pull request that references its issue with `Refs #<number>`. Add tests for new behavior, including failure and tenant isolation cases. Never commit secrets, access tokens or customer data.
