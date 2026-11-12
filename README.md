# WhatsApp SaaS

A multi-tenant WhatsApp Business customer-support and automation platform for Indian SMEs.

## Product principles
- Each business connects its own WhatsApp Business Platform account through Meta's official onboarding.
- Businesses pay Meta's WhatsApp messaging charges directly; this product charges a separate SaaS subscription.
- Easy guided onboarding, a shared team inbox, agent routing, visual chatbot flows and campaign tools.
- Official Meta APIs only. No unofficial WhatsApp Web automation.

## Stack
- **Frontend:** Next.js, React, TypeScript, shadcn/ui, React Flow
- **Backend:** Go modular monolith, net/http, PostgreSQL, pgx/sqlc foundation, River jobs
- **Local infrastructure:** Docker Compose and Mailpit email capture

## Local development

Copy `.env.example` to `.env`, then start the local stack:

```sh
docker compose up --build -d
```

Open http://localhost:3000 and register an account. Local invitation/reset emails appear at http://localhost:8025. Migrations run automatically before the API starts. Use Workspace to connect simulated WhatsApp, then Simulate message in the inbox.

See [the complete local demo, tests and recovery guide](docs/local-mvp.md). Database changes live in `backend/db/migrations/`; see [database migrations](docs/database-migrations.md) for manual commands.

## Planned milestones
M0 Engineering Foundation; M1 Identity & Onboarding; M2 WhatsApp Integration; M3 Shared Inbox; M4 Chatbot Engine; M5 Contacts & Campaigns; M6 Billing & Launch.

## MVP vertical slice
Register → create workspace → connect Meta WhatsApp → receive inbound webhook → display in inbox → assign agent → send reply → show delivery status.

## Security & compliance
Enforce tenant isolation on all reads/writes; encrypt Meta credentials; verify webhook signatures; process events idempotently; track customer consent and opt-outs; comply with Meta platform policies.

## Project status
Local support MVP: persisted authentication/reset, workspace memberships/invitations, simulated WhatsApp, durable inbound/outbound processing, a live shared inbox, assignment, notes/tags/media and a versioned chatbot editor with human handover. The frontend uses shadcn/ui.

Live Meta credentials, account approvals and Embedded Signup acceptance are separate checks. Read [Meta setup and remaining live acceptance](docs/meta-setup.md). Billing, campaigns and production hosting remain outside this delivery.

See [the GitHub issues](../../issues) for the implementation backlog. All pricing and operational assumptions are subject to validation.
