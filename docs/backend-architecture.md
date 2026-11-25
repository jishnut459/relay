# Backend module boundaries

The Go backend is a modular monolith. Packages under `backend/internal/` are organized by business capability and communicate through small interfaces rather than package-to-package implementation access.

## Dependency direction

`tenancy` is the shared foundation. Every tenant-owned operation accepts a `tenancy.Scope`; it rejects a missing workspace ID at the boundary. The feature packages `identity`, `whatsapp`, `inbox`, `campaigns`, and `billing` may depend on `tenancy`, but must not import each other directly. Automation is deferred and has no active implementation.

The API and worker composition roots may import feature packages and provide implementations. Future cross-module behavior belongs behind a contract owned by the consuming module or in an explicit application-service package, not through a dependency cycle.

## Contract conventions

- Keep interfaces small and define them next to the consumer.
- Require `tenancy.Scope` for every workspace-owned read or write.
- Do not put transport, database, or Meta API clients in domain contracts.
- Add an implementation only in the module that owns the behavior, with tests for success, error, and tenant-isolation paths.
