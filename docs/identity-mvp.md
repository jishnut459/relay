# Authentication completion

The authentication handlers from draft PR #82 now support session lookup and
single-use, 30-minute password reset tokens. Reset completion revokes all of the
user's sessions and outstanding reset tokens. Tokens are stored only as hashes.
Apply migration 000003 before running these handlers.

All API mutations require an exact `Origin: APP_ORIGIN` and `X-CSRF: 1` header.
The browser uses the Next.js same-origin proxy. Cookies are HttpOnly, SameSite=Lax
and Secure unless `APP_ENV=local` or `test` is explicitly selected. Configure
`SMTP_ADDR` for reset and invitation email; local Compose uses Mailpit.

New passwords require at least eight characters, including an uppercase letter, a lowercase letter and a number. A character may appear at most twice in a row. Passwords are limited to 72 UTF-8 bytes. Authentication attempts are limited per client IP.
`GET /api/v1/auth/session` rejects expired or revoked sessions. Logout is durable.
