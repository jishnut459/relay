# Continuous integration

Pull requests run the **Verify** workflow:

- backend sqlc generation, tests, vet, and formatting;
- Compose startup, health checks, browser acceptance, and migration apply/rollback/reapply;
- frontend tests, typecheck, lint, and production build;
- OpenAPI linting.

Backend tests create disposable PostgreSQL databases. Compose browser tests cover
onboarding, local email invitations, two-agent assignment/reply, delivery, chatbot
handover and mobile navigation. Desktop/mobile screenshots and failure traces are
uploaded as the `browser-acceptance` artifact. No production credentials are used.

## Required checks

Repository administrators should configure the `backend`, `compose`, `frontend`, and `openapi` workflow checks as required on the default branch. That makes failures block merge while preserving the workflow as the executable source of the quality gate.
