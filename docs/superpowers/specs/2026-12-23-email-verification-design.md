# Email verification before an account exists (#153)

Status: approved on 2026-12-23.

## Intent

Nobody can use an account for an email address they do not control. Existing users keep access. Invited users do not prove the same address twice.

Non-goals: magic-link or passwordless login, social login, changing the login or password-reset flows.

## Approaches

- **A. Signup keeps email and password; unverified users see "check your inbox".** Matches the original issue text, but needs an unverified state, ownership claiming, and a password check on the link.
- **B. Email first, password after verification (chosen).** No unverified account ever exists, so squatting is impossible. Changes the signup screen.

## Design

1. Signup takes the email only and shows "Check your inbox" with a resend button.
2. The email has a "Verify email" button. The link lasts 24 hours and works once. A new request replaces the previous link.
3. The link opens "Set your password". Opening it changes nothing, because email scanners open links. Submitting the password creates the user, consumes the token in the same transaction, and signs the user in.
4. If the address already has an account, the response and screen are identical. The email says the account exists and links to password reset.
5. An invited user skips the verification email: the invitation link opens "Set your password" with the address fixed. The server takes the address from the unexpired invitation, never from the client. The user then accepts the invitation as today.
6. Existing users are unchanged. Every `users` row is verified by construction, so no column or backfill is needed.
7. An expired, used, replaced or malformed link shows a clear message and a way to request a new one.
8. A failed delivery returns an error and leaves nothing that blocks a retry.

## API

- `POST /api/v1/auth/signup` `{email}` returns 202. Resend is the same call.
- `POST /api/v1/auth/signup/confirm` `{token, password}` returns 204 and sets the session cookie.
- `POST /api/v1/auth/signup/invite` `{token, password}` returns 204 and sets the session cookie. If the address already has an account it tells the person to sign in.

All three use the existing same-origin check, and `confirm` and `invite` apply the existing password rules.

## Data

New migration with `pending_signups(email primary key, token_hash unique, expires_at, created_at)`. Only the token hash is stored. Rollback drops the table, which only discards signups that were not completed.

## Rate limits

The existing per-connection limit applies to all three calls. Signup also allows 3 emails per address per 15 minutes and answers 429 beyond that, whether or not the address has an account. The limiter stays in memory.

## Verification

- Backend tests: success, expired, reused, replaced, malformed, existing address, delivery failure, rate limit, invitation (valid, expired, revoked, used), and that no workspace API is reachable before an account exists.
- Migration up and down.
- Browser tests create accounts through the real flow, reading the link from Mailpit.
- Update `scripts/live-smoke.mjs`, `scripts/openapi.mjs`, `docs/openapi.yaml` and `docs/authentication.md`.
