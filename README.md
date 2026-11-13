# WhatsApp SaaS

A multi-tenant customer-support and conversation-automation SaaS for businesses using the official WhatsApp Business Platform. The current delivery is a credential-free local support MVP with a shared inbox, team roles, durable message processing, and a versioned chatbot flow. Live Meta onboarding and account acceptance are still in progress.

## Product principles

- Each business owns its workspace and connects its own WhatsApp Business Account (WABA).
- The customer pays Meta messaging charges directly; the SaaS subscription is separate.
- Use Meta's official WhatsApp Cloud API only. The product does not automate WhatsApp Web.
- Keep customer messages, credentials, jobs, and media scoped to the workspace that owns them.
- Persist outbound messages before sending and make inbound processing idempotent and retryable.
- Keep the local simulator separate from live mode so contributors can build without Meta credentials.

## Architecture at a glance

```mermaid
flowchart LR
  Browser["Browser<br/>React + shadcn/ui"]
  Proxy["Same-origin API proxy<br/>Next.js route handler"]
  API["Go API<br/>net/http + identity + support"]
  DB[("PostgreSQL<br/>product data + River jobs")]
  Workers["River workers<br/>embedded in API or optional worker process"]
  Meta[Meta WhatsApp Cloud API]
  Mail["SMTP<br/>Mailpit locally"]
  Fake[Local fake adapter]
  Browser -->|HTTPS / same-origin cookie| Proxy
  Proxy -->|internal HTTP| API
  API <-->|queries / transactions| DB
  API -->|persist job with product row| DB
  Workers -->|claim / retry jobs| DB
  Workers -->|live send / media upload| Meta
  Meta -->|signed webhook| API
  API -->|password reset / invitation email| Mail
  Workers -->|local simulation| Fake
```

The application is a **Go modular monolith**, not a set of independently deployed microservices. PostgreSQL is the durable system of record and also backs River's job queue. The API starts River workers by default; an optional worker container can add processing capacity. The Next.js server proxies browser API calls to the Go API, keeping browser requests same-origin and forwarding the session cookie and CSRF header.

## Main components

| Component | Responsibility |
|---|---|
| `frontend/` | Next.js App Router, React, TypeScript, shadcn/ui components, shared inbox, workspace settings, and React Flow automation editor/simulator. |
| `frontend/app/api/[...path]/route.ts` | Same-origin proxy to the internal Go API; forwards cookies, origin, CSRF and SSE resume headers; disables caching. |
| `backend/cmd/api` | Loads configuration, connects to PostgreSQL, registers auth/support routes, starts River workers, and serves health checks. |
| `backend/internal/identity` | Signup/login, password hashing, cookie sessions, logout/revocation, password reset, configurable sender and authenticated TLS SMTP, request validation and rate limiting. |
| `backend/internal/support` | Workspace membership/roles, WhatsApp connection, webhook ingestion, inbox and media APIs, message processing, SSE, and chatbot runtime. |
| `backend/internal/tenancy` | Shared tenant-scope helpers and isolation tests. Tenant authorization is enforced in request handling and workspace-qualified SQL queries. |
| `backend/cmd/worker` | Optional second River worker process using the same database and support adapters. |
| `backend/db/migrations/` | Reversible PostgreSQL schema migrations. River maintains its own queue schema migration history. |
| `compose.yaml` | Local PostgreSQL, migration job, Go API, Next.js frontend, Mailpit, and optional worker profile. Services bind to loopback for local use. |

## Request and trust boundaries

1. The browser calls `/api/v1/...` on the frontend origin. The Next.js route proxies the request to the API's internal URL and does not expose that URL to client code.
2. The API validates the session cookie. Mutating browser requests also require the configured same-origin `Origin` and CSRF marker. Public Meta webhook routes are separate from workspace-authenticated routes.
3. For a workspace route, the API checks that the authenticated user is a current member of the workspace in the path before passing that workspace scope to the handler. Owner/admin-only actions are checked on the server.
4. Queries for conversations, messages, media, connections, workflow state and audit history include the authorized workspace ID. IDs alone do not grant access.
5. Live Meta credentials are encrypted at rest with AES-GCM using `CREDENTIAL_KEY`. They are not returned to the frontend. Logs and provider-facing errors must not expose tokens or raw provider response bodies.

Local development uses HTTP and a local cookie configuration. Outside local/test mode, the API requires an HTTPS app origin. Production deployment still needs a deliberate TLS termination, secret-management, database-backup, monitoring, and operational-security setup.

## WhatsApp message lifecycle

### Incoming messages and delivery events

```mermaid
sequenceDiagram
  participant Meta
  participant API as Go API
  participant DB as PostgreSQL
  participant Q as River worker
  participant UI as Inbox browser
  Meta->>API: POST /webhooks/meta + X-Hub-Signature-256
  API->>API: Validate HMAC against raw request bytes
  API->>DB: Store accepted event + enqueue job in one transaction
  API-->>Meta: Acknowledge accepted webhook
  Q->>DB: Claim durable event job
  Q->>DB: Deduplicate/provider-match and update contact, conversation, message or delivery state
  UI->>API: Authenticated workspace SSE connection
  API-->>UI: Workspace revision notification
  UI->>API: Refetch current conversation data
```

Webhook events are size-bounded, signature-checked, persisted before acknowledgement, deduplicated, and processed asynchronously. A database-backed River job retries transient processing failures; replayed event bodies do not create duplicate conversations/messages. The SSE stream is workspace-authorized and tells the client to refetch current state rather than treating the event payload as a complete data snapshot.

### Outgoing replies

Browser/API arrows below are logical calls through the same-origin proxy. Private notes are stored locally in the inbox and are never queued for a provider send.

```mermaid
sequenceDiagram
  participant UI as Inbox browser
  participant API as Go API
  participant DB as PostgreSQL
  participant Q as River worker
  participant Provider as Fake adapter or Meta Cloud API
  UI->>API: Reply or attachment + client idempotency key
  API->>API: Check membership, conversation, connection and policy
  API->>DB: Persist message and enqueue outbound job in same transaction
  API-->>UI: Queued message
  Q->>DB: Load message and current connection
  Q->>DB: Commit live send intent before the external POST
  Q->>Provider: Send through selected adapter
  Provider-->>Q: Provider message ID / error
  Q->>DB: Persist sent, definite failure or uncertain outcome
  Provider-->>API: Later delivery/read/failure webhook
  API->>DB: Reconcile monotonic delivery state
```

Free-form customer replies are allowed only while the 24-hour service window is open. Outside that window, the backend requires a currently approved template. Body/footer templates support bounded positional text parameters with server-rendered history and approval checks before sending. Live sends commit intent before the external POST. Unknown outcomes stop automatic resend and require a matching callback or audited human confirmation; definite throttling remains retryable. Exactly-once external delivery cannot be guaranteed. Real-provider callback and recovery behavior still require live acceptance.

## Fake and live provider modes

- **Local/test:** workspace owners/admins can connect the deterministic fake adapter and use the **Simulate message** action. Fake inbound controls are registered only in local/test mode. No Meta credentials or real messages are used.
- **Live credential connection:** outside local mode, an owner/admin can submit a phone number ID, WABA ID and access token after server readiness checks pass. The API verifies the phone under the selected WABA, confirms app subscription, encrypts the token, and stores connection metadata. Failed reconnection leaves the existing connection intact.
- **Hosted customer onboarding:** Meta Embedded Signup is not implemented yet. Production customer onboarding needs an approved Meta app/configuration and acceptance of the authorization-code exchange, permission grants, cancel/retry behavior, webhook events and real sends.

The live path has not yet been accepted against a real business account. See [Meta setup and live acceptance](docs/meta-setup.md) before configuring credentials. Never put real credentials in the local `.env` or local Compose stack.

## Data and tenancy model

The current schema is shared PostgreSQL tables with explicit workspace ownership. Important records include:

- **Identity:** users, password-reset tokens and sessions.
- **Workspace:** workspaces, workspace memberships/roles, business profile and invitations.
- **WhatsApp:** one connection per workspace, encrypted credential, phone/WABA identifiers and status.
- **Inbox:** contacts, conversations, ordered messages, media blobs, delivery events and append-style audit entries.
- **Inbound processing:** accepted webhook payload/digest and River jobs; payload digest/provider IDs support deduplication.
- **Automation:** editable workflow draft, immutable published versions, and per-conversation execution state.

Migrations are under `backend/db/migrations/`. Tenant scoping is enforced in the application/API query layer; it is not currently a claim that every tenant table is guarded by PostgreSQL row-level security. Keep workspace scope explicit in any new query, job payload, cache key, file access, and event stream. Integration tests exercise cross-workspace denial.

## Shared inbox and automation behavior

- Inbox APIs provide cursor-paginated conversations and message history, assignment/availability, read/unread, tags, notes, close/reopen, authenticated media access and delivery states.
- Workspace updates use authenticated Server-Sent Events (SSE). Clients reconnect/refetch after a stream update; normal REST APIs remain the source of truth.
- Selected thread details refresh independently of inbox filters. Request ordering and workspace/thread guards keep old responses from undoing a close or mixing customer histories.
- The current visual chatbot editor uses React Flow with start, message, choice, condition and human-handover nodes. Drafts are validated and published as immutable versions. Runtime state is persisted and bot execution stops after human takeover/agent reply.
- The simulator runs the draft without sending messages to a customer. It is not an emulator of all live WhatsApp behavior.

## Local development topology

```mermaid
flowchart TB
  subgraph Compose[Docker Compose on loopback]
    Web[Frontend :3000]
    API[API :8080]
    PG[(PostgreSQL :5432)]
    MP["Mailpit UI :8025<br/>SMTP :1025"]
    Mig[One-shot migration service]
    Worker[Optional worker profile]
  end
  Web --> API
  API --> PG
  API --> MP
  Mig --> PG
  Mig -. schema ready before startup .-> API
  Worker --> PG
```

Start the local stack:

```sh
docker compose up --build -d
```

Open [http://localhost:3000](http://localhost:3000) and register. Password-reset and invitation mail is captured in [Mailpit](http://localhost:8025). PostgreSQL data persists in the `postgres_data` volume. To run an additional worker process, start the Compose `worker` profile. The API already runs workers by default.

For real invitation and reset email, configure a verified sender and authenticated
STARTTLS/implicit TLS SMTP using the [email setup guide](docs/live-infrastructure.md#configure-email-delivery).
The password is mounted into API only. Private capture remains the default;
external provider delivery requires separate acceptance.

Full demo steps, verification commands and recovery guidance are in [docs/local-mvp.md](docs/local-mvp.md). API contract: [docs/openapi.yaml](docs/openapi.yaml). Migration operations: [docs/database-migrations.md](docs/database-migrations.md).

An independent live-account infrastructure stack is available in
[`deploy/compose.live.yaml`](deploy/compose.live.yaml), with HTTPS ingress, private
database/API/workers, file-mounted secrets and encrypted backup/restore tooling.
It starts without Meta credentials and keeps simulator endpoints disabled. See
[live infrastructure setup and recovery](docs/live-infrastructure.md); real Meta
acceptance and production launch review remain outstanding.

## Current status and roadmap boundary

**Implemented and verified locally:** authentication/reset, workspaces/memberships/invitations, fake WhatsApp integration, durable inbound/outbound processing, shared inbox, assignment, notes/tags/media, SSE updates, and a basic versioned chatbot with human handover.

**Remaining for live WhatsApp acceptance:** hosted Embedded Signup, actual app/account permissions and credentials, public HTTPS webhook validation, real sends/media/templates/delivery callbacks, token expiry/revocation and credential rotation/recovery, and real-provider acceptance of ambiguous-send reconciliation. Positional text template parameters, inbound PNG/JPEG/PDF downloads up to 5 MiB, persisted send intent and uncertain-outcome controls are implemented with mocked-provider coverage. Named/richer template components, template-list pagination, other attachment formats and real provider behavior remain acceptance work.

**Later product scope:** broadcast marketing campaigns, Shopify/Amazon Seller integrations, billing, additional channels, advanced AI, and production hosting are not part of the current local support MVP. The eventual architecture should add these behind explicit modules/adapters and workspace-scoped APIs, not imply they are already available.

See [docs/HANDOFF.md](docs/HANDOFF.md) for engineering continuation notes and [GitHub issues](https://github.com/jishnut459/whatsapp-saas/issues) for the backlog.
