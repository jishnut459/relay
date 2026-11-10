# WhatsApp SaaS

A multi-tenant WhatsApp Business customer-support and automation platform for Indian SMEs.

## Product principles
- Each business connects its own WhatsApp Business Platform account through Meta's official onboarding.
- Businesses pay Meta's WhatsApp messaging charges directly; this product charges a separate SaaS subscription.
- Easy guided onboarding, a shared team inbox, agent routing, visual chatbot flows and campaign tools.
- Official Meta APIs only. No unofficial WhatsApp Web automation.

## Proposed stack
- **Frontend:** Next.js, React, TypeScript, React Flow
- **Backend:** Go modular monolith, Chi, PostgreSQL, pgx/sqlc, River jobs
- **Infrastructure:** Docker Compose, Caddy, OpenTelemetry, Prometheus/Grafana; optional Valkey

## Local development

Copy `.env.example` to `.env`, then start the local stack:

```sh
docker compose up --build -d
```

Database schema changes live in `backend/db/migrations/`. Apply them with `make migrate-up`, roll back the latest migration with `make migrate-down`, and regenerate pgx/sqlc code with `make sqlc-generate`. See [database migrations](docs/database-migrations.md) for the full workflow.

## Planned milestones
M0 Engineering Foundation; M1 Identity & Onboarding; M2 WhatsApp Integration; M3 Shared Inbox; M4 Chatbot Engine; M5 Contacts & Campaigns; M6 Billing & Launch.

## MVP vertical slice
Register → create workspace → connect Meta WhatsApp → receive inbound webhook → display in inbox → assign agent → send reply → show delivery status.

## Security & compliance
Enforce tenant isolation on all reads/writes; encrypt Meta credentials; verify webhook signatures; process events idempotently; track customer consent and opt-outs; comply with Meta platform policies.

## Project status
Planning and issue backlog. No production functionality is implemented yet.

See [the GitHub issues](../../issues) for the implementation backlog. All pricing and operational assumptions are subject to validation.
