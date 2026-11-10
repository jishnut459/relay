# Continuous integration

Pull requests run the **Verify** workflow:

- backend sqlc generation, tests, vet, and formatting;
- Compose startup, health checks, and migration apply/rollback/reapply;
- frontend tests, typecheck, lint, and production build;
- OpenAPI linting.

## Required checks

Repository administrators should configure the `backend`, `compose`, `frontend`, and `openapi` workflow checks as required on the default branch. That makes failures block merge while preserving the workflow as the executable source of the quality gate.
