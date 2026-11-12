# Authentication

The identity foundation stores normalized email addresses with bcrypt password hashes. Sessions use opaque, random tokens; only a SHA-256 token hash is stored in PostgreSQL. Session cookies must be HttpOnly, Secure, and SameSite=Lax.

Authentication endpoints use `/api/v1/auth`: signup, login, logout, session lookup,
password-reset request and confirmation. Reset tokens expire after 30 minutes and
are single-use; reset completion revokes all sessions. Attempts are rate limited.
All mutations require exact `Origin: APP_ORIGIN` and `X-CSRF: 1`. The frontend proxies
same-origin requests. Secure cookies are relaxed only for explicit `APP_ENV=local`
or `test`. See [identity details](identity-mvp.md).
