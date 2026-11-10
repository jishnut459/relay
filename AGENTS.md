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
8. Do not claim an implementation or test has passed unless actually verified. Keep PRs draft while verification is incomplete.
9. Prefer small, reviewed increments; document schema migrations, rollback and environment changes.
10. Avoid introducing unnecessary infrastructure or paid dependencies.

## Current handoff
- PR #47 (foundation) and PR #48 (local Docker Compose stack) have been merged into `main` after CI passed.
- GitHub issues #1 and #2 remain open intentionally, pending explicit acceptance/closure.
- Next planned implementation: issue #3, PostgreSQL migrations and sqlc generation.
- Also prioritize planning issue #49 (lockfiles/toolchain pinning) and #50 (integration test infrastructure) before expanding feature work.
- No WhatsApp Meta integration, authentication, billing or production deployment is implemented yet.

## First Codex task
Inspect the current `main` branch and issue #3. Implement a minimal, reversible PostgreSQL migration workflow and sqlc setup. Add CI verification and a concise README with migration commands. Do not implement unrelated business features. Open a PR referencing #3 and leave the issue open until acceptance.
