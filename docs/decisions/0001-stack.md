# ADR 0001: Initial application stack

**Status:** Proposed

Use Next.js and TypeScript for the web application, Go for the API/worker, and PostgreSQL for persistent storage. Start as a modular monolith to simplify deployment and tenant isolation. Prefer official Meta Cloud API integration, SQL migrations and generated SQL queries.

Review framework and dependency versions before production release.
