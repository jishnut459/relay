# Configuration and logging

The backend loads typed configuration at startup. `DATABASE_URL` is required and must be a `postgres://` or `postgresql://` URL; `API_ADDR` defaults to `:8080`.

Logs are JSON structured logs. Request middleware assigns an `X-Request-ID` when the caller does not provide one and includes it in completion logs. Never log raw environment values, access tokens, or database URLs with passwords. Use the shared redaction helper when a connection target must be recorded.
