# Authentication

The identity foundation stores normalized email addresses with bcrypt password hashes. Sessions use opaque, random tokens; only a SHA-256 token hash is stored in PostgreSQL. Session cookies must be HttpOnly, Secure, and SameSite=Lax.

Authentication endpoints use `/api/v1/auth`: signup, signup confirmation, invitation
signup, login, logout, session lookup, password-reset request and confirmation.

An account is created only after its owner proves control of the address:

1. `signup` takes an email address and mails a link. Only the token hash is stored, in
   `pending_signups`. The link lasts 24 hours, works once and is replaced by a new request.
2. `signup/confirm` takes the token and a password, creates the user and signs in. Opening
   the link alone changes nothing, so email scanners cannot use it up.
3. `signup/invite` does the same for an unexpired invitation, using the invitation's address.

Signup answers the same way for a registered address, which is emailed a notice instead.
It allows 3 emails per address per 15 minutes, held in memory.

Reset tokens expire after 30 minutes and are single-use; reset completion revokes all
sessions. Attempts are rate limited per connection.

Schema: migration `000122_pending_signups`. Rolling it back (`migrate down 1`) drops only
unfinished signups. Existing accounts need no change.
All mutations require exact `Origin: APP_ORIGIN` and `X-CSRF: 1`. The frontend proxies
same-origin requests. Secure cookies are relaxed only for explicit `APP_ENV=local`
or `test`. See [identity details](identity-mvp.md).
