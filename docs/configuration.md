# Configuration and logging

The backend loads typed configuration at startup. `DATABASE_URL` is required and must be a `postgres://` or `postgresql://` URL; `API_ADDR` defaults to `:8080`.

The support runtime also requires `APP_ORIGIN` (HTTPS outside local/test mode),
`APP_ENV`, and a base64 32-byte `CREDENTIAL_KEY` outside explicit local/test mode.
`SMTP_ADDR` supplies invitation/reset mail. Local Compose configures Mailpit and
simulation-only Meta settings. See [Meta credential setup](meta-setup.md) for live
app secrets, webhook verification and explicit Graph API version selection.

`PROOFREAD_URL` is the address of the [Proofread](proofread.md) model. Proofread is off while it is empty.

Logs are JSON structured logs. Request middleware assigns an `X-Request-ID` when the caller does not provide one and includes it in completion logs. Never log raw environment values, access tokens, or database URLs with passwords. Use the shared redaction helper when a connection target must be recorded.
