# Codex development instructions

## Project
Open-source-first multi-tenant WhatsApp SaaS for small businesses. Repository: `jishnut459/whatsapp-saas`. The source of truth for scope and sequence is `docs/BACKLOG.md` and GitHub issues.

## Architecture
- Next.js/TypeScript frontend under `frontend/`
- Go API and worker under `backend/`
- PostgreSQL 17 via `compose.yaml`
- Official Meta WhatsApp Cloud API only; never use WhatsApp Web automation
- Tenant-scoped data and strict isolation
- Customer owns Meta business account and pays Meta messaging costs directly; SaaS subscription is separate
- Guided onboarding, starter bot templates and visual flow builder

## Working agreement
1. Read `docs/BACKLOG.md`, the relevant GitHub issue, and related code before implementing.
2. Work on a focused feature branch; open a PR with `Refs #<issue-number>`, **not** `Closes #<issue-number>`.
3. Keep GitHub issues **open after merging** until acceptance criteria and manual checks are verified. Do not auto-close issues.
4. Write tests for new behavior, including failure paths and tenant isolation when relevant.
5. Run `go test ./...` and `go vet ./...` from `backend/`; run `npm run typecheck`, `npm run lint`, and `npm run build` from `frontend/`.
6. For Compose changes, run `docker compose config --quiet`, `docker compose up --build -d` and verify `/healthz` plus frontend availability.
7. Never commit secrets, real Meta access tokens or customer data.
8. Do not claim an implementation or test has passed unless actually verified. Open PRs ready for review, not as drafts, and list any checks still open in the description.
9. Prefer small, reviewed increments; document schema migrations, rollback and environment changes.
10. Avoid introducing unnecessary infrastructure or paid dependencies.
11. When a PR is ready, mark it ready for review and run `gh pr merge <number> --auto --squash`. GitHub merges it once the required checks pass. Drafts are never merged.
12. Merging does not deploy. Run **Deploy staging** only when the user asks for it.

## Current handoff
- Foundation, migrations/sqlc, CI, API conventions, module boundaries and config/logging are merged.
- PR #82 completed persisted authentication and merged after Verify run 127 passed.
- PR #83 delivered the durable support backend/local stack after Verify run 130 passed.
- PR #84 delivered the shadcn/ui dashboard and Linux browser acceptance after Verify run 133 passed.
- The active delivery is the local support MVP described in `docs/local-mvp.md`.
- Use `docs/meta-setup.md` for credential configuration and outstanding live acceptance.
- Issues remain open until their full acceptance criteria are verified.
- The user authorizes merging each verified increment after required checks pass.
- Billing, campaigns and production hosting are outside the current local MVP.
