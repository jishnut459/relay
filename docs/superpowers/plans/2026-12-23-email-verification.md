# Email Verification Before Account Creation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Create an account only after the person proves they control the email address.

**Architecture:** Signup stores a pending row (email, token hash, expiry) and mails a link. Submitting a password with that token creates the user and session in one transaction. An invitation token does the same without a second email.

**Tech Stack:** Go (net/http, pgx), PostgreSQL 17, Next.js/TypeScript, Playwright, Mailpit.

**Spec:** `docs/superpowers/specs/2026-12-23-email-verification-design.md` (issue #153)

## Global Constraints

- Verification link lasts 24 hours, works once, and a new request replaces the previous one.
- Only token hashes are stored (`NewSessionToken` / `HashSessionToken`).
- Signup: 3 emails per address per 15 minutes, then 429, whether or not an account exists. The existing per-connection limit covers all three calls.
- Signup responses are identical for new and existing addresses.
- Opening a link changes nothing.
- No new dependencies. No `email_verified` column.
- Login and password reset behaviour stay unchanged.
- PR body uses `Refs #153`. Keep the PR draft until verification is complete.

## Review Focus

1. Address typed with capitals or spaces: treated as the same address (Task 2, `TestSignupFlow`).
2. Weak password on the set-password page: 400, and the link still works afterwards (Task 2).
3. Two submits of the same link at once: exactly one account, the other gets 400 (Task 1).
4. Mail server down on resend: 503, and the earlier link still works (Task 2).
5. Signed-in person opens a `?verify=` link: told to sign out first, not silently shown the dashboard (Task 3).

---

### Task 1: Pending signups in the database

**Files:**
- Create: `backend/db/migrations/000122_pending_signups.up.sql`, `.down.sql`
- Create: `backend/internal/identity/signup.go`, `signup_integration_test.go`
- Modify: `backend/internal/support/integration_test.go:72` (append 000122 down first in the list, up last)
- Modify: `.github/workflows/verify.yml:695` (`down 6` becomes `down 7`; add a check that `pending_signups` is gone after rollback and present after `up`)

**Interfaces:**
- Produces:
  - `var ErrInvalidToken, ErrAccountExists error`
  - `(s *Store) HasAccount(ctx, email string) (bool, error)`
  - `(s *Store) StartSignup(ctx, email string, send func(token string) error) error`: upserts the row and commits only if `send` returns nil.
  - `(s *Store) ConfirmSignup(ctx, token, password string) (session string, err error)`
  - `(s *Store) SignupFromInvite(ctx, inviteToken, password string) (session string, err error)`
- `Store.Register` stays for test fixtures only; no HTTP route calls it after Task 2.

- [ ] **Step 1: Write the migration**

```sql
CREATE TABLE pending_signups (
    email TEXT PRIMARY KEY CHECK (email = lower(email) AND char_length(email) > 3),
    token_hash BYTEA NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

Down: `DROP TABLE IF EXISTS pending_signups;`

- [ ] **Step 2: Write failing tests** in `signup_integration_test.go`. Reuse the throwaway-database setup from `store_integration_test.go` (move it to a `testDatabase(t)` helper) and apply migrations 000001, 000002, 000003, 000004, 000010, 000122, plus any others that `invitations` needs.
  - `TestConfirmSignup`: no `users` row after `StartSignup`; confirm creates one and the session resolves; replay returns `ErrInvalidToken`.
  - `TestConfirmSignupRejects`: expired (`UPDATE pending_signups SET expires_at=now()-interval '1 second'`), replaced by a second `StartSignup`, and `"garbage"` all return `ErrInvalidToken`.
  - `TestConfirmSignupOnce`: two goroutines confirm one token; one succeeds, one gets `ErrInvalidToken`, one user row.
  - `TestStartSignupSendFailureKeepsOldLink`: second call's `send` errors; the first token still confirms.
  - `TestSignupFromInvite`: valid creates a user with the invitation's email and leaves the invitation in place; expired and unknown (revoked and used rows are deleted) return `ErrInvalidToken`; a second call returns `ErrAccountExists`.
- [ ] **Step 3: Run** `go test ./internal/identity/ -run 'Signup' -v` with `TEST_DATABASE_URL` set. Expected: FAIL, undefined `StartSignup`. A SKIP is not a pass.
- [ ] **Step 4: Implement** `signup.go`. Hash the password before opening the transaction. Confirm does `DELETE ... RETURNING email`, `INSERT INTO users ... ON CONFLICT (email) DO NOTHING`, then inserts the session in the same transaction.
- [ ] **Step 5: Run** the same command and `go test ./internal/support/`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: store pending signups until the email is verified (#153)`

### Task 2: API and emails

**Files:**
- Modify: `backend/internal/identity/http.go`, `email_templates.go`, `http_test.go`
- Create: `backend/internal/identity/signup_http_test.go`
- Modify: `backend/internal/support/integration_test.go` (`testClient.login` uses `identity.NewStore(pool).Register`, then the login call)
- Modify: `scripts/openapi.mjs`, `docs/openapi.yaml` (regenerate), `scripts/live-smoke.mjs`, `docs/authentication.md`

**Interfaces:**
- Consumes: Task 1 methods.
- Produces:
  - `POST /api/v1/auth/signup` `{email}` → 202; 429 with `Retry-After: 900`; 503 `Email delivery unavailable`
  - `POST /api/v1/auth/signup/confirm` `{token,password}` → 204 + cookie; 400 `This verification link is invalid or has expired`
  - `POST /api/v1/auth/signup/invite` `{token,password}` → 204 + cookie; 400 `This invitation link is invalid or has expired`; 409 `An account already exists for this email. Sign in instead.`
  - Email subjects `Verify your email` (button `Verify email`, link `/?verify=TOKEN`, "expires after 24 hours and can be used once") and `You already have a Relay account` (button `Reset password`, link `/?forgot=1`)
  - `HTTPHandler.emailLimiter = NewRateLimiter(3, 15*time.Minute)`, keyed by normalized email

- [ ] **Step 1: Write failing tests** in `signup_http_test.go`, with a small capturing SMTP listener:
  - `TestSignupFlow`: signup with `" Owner@Example.TEST "` returns 202, mail goes to `owner@example.test`; login before confirm is 401; weak password on confirm is 400 and the token still works; confirm is 204 with a `session` cookie.
  - `TestSignupExistingAccount`: same status and empty body as a new address; subject is `You already have a Relay account`; password unchanged.
  - `TestSignupEmailLimit`: 4th request for one address is 429, for both new and existing addresses.
  - `TestSignupDeliveryFailure`: unreachable SMTP gives 503, previous token still confirms.
  - `TestSignupInvite`: 204, 400 and 409 cases.
  - In `support/integration_test.go`, one case: before confirm, `GET /api/v1/workspaces` is 401; after an invite signup the user sees no workspace until accepting, then only the inviting one.
- [ ] **Step 2: Run** `go test ./internal/identity/ ./internal/support/`. Expected: FAIL.
- [ ] **Step 3: Implement** the handlers and two templates using `renderEmail`, `SendEmail` and `validateNewPassword`.
- [ ] **Step 4: Update** the OpenAPI source and regenerate `docs/openapi.yaml`. In `live-smoke.mjs`, sign up, read `Verify your email` through `capturedMail`, confirm, then log in. Update `docs/authentication.md`, including rollback (`migrate down 1` drops only unfinished signups).
- [ ] **Step 5: Run** from `backend/`: `go test ./...` and `go vet ./...`. Expected: PASS. Then `npx --yes @redocly/cli@1.27.0 lint docs/openapi.yaml`. Expected: no errors.
- [ ] **Step 6: Commit** `feat: require email verification to sign up (#153)`

### Task 3: Signup screens

**Files:**
- Create: `frontend/components/auth.tsx` (move `Auth`, `AuthPasswordField`, `AuthErrors` and the password checks out of `app/page.tsx`)
- Modify: `frontend/app/page.tsx`

**Interfaces:**
- Consumes: Task 2 routes.
- Produces (labels Task 4 relies on):

| Mode | Entered by | Heading | Fields | Button |
|---|---|---|---|---|
| `signup` | "New to Relay? Create an account" | Your team starts here | Work email | Continue |
| `sent` | after `signup` | Check your inbox | none; shows the address | Resend email |
| `verify` | `?verify=TOKEN` | Set your password | Password, Confirm password | Create account |
| `invite` | invitation, signed out | Join {workspace} | Work email (read only), Password, Confirm password | Create account |

- `invite` has "Already have an account? Sign in". `?forgot=1` opens `reset` mode. A rejected verify link shows the server message and a "Request a new link" button back to `signup`.

- [ ] **Step 1: Move** the auth code to `components/auth.tsx` with no behaviour change. Run `npm run typecheck`. Expected: PASS.
- [ ] **Step 2: Implement** the modes. After `verify` or `invite` succeeds: `notifySessionChange()`, remove `verify` from the URL (keep `invite` so Accept invitation still shows), load `/auth/session`. A signed-in person with `?verify=` sees "Sign out to finish creating the other account."
- [ ] **Step 3: Run** from `frontend/`: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`. Expected: PASS.
- [ ] **Step 4: Commit** `feat: verify email before setting a password (#153)`

### Task 4: Browser tests

**Files:**
- Create: `frontend/e2e/account.ts`
- Modify: every spec in `frontend/e2e/` that calls `/auth/signup` or fills the signup form (`git grep -n "auth/signup\|Create an account" frontend/e2e`)

**Interfaces:**
- Produces:
  - `mailToken(request, email, param: "verify" | "invite"): Promise<string>` polls Mailpit at `MAILPIT_URL || http://localhost:8025`
  - `createAccount(request, email, password): Promise<void>` calls signup, `mailToken`, confirm; honours `Retry-After` on 429; leaves the request context signed in

- [ ] **Step 1: Write** `account.ts` and replace each signup-then-login pair with `createAccount`.
- [ ] **Step 2: Rewrite** `journey.spec.ts`: the owner goes through email, "Check your inbox", the mailed link and set password; the agent sets a password from the invitation link. Move the field-error test to the verify screen. Run `verifyEmailPreview` on the verification email.
- [ ] **Step 3: Run** `docker compose config --quiet`, `docker compose up --build -d`, `docker compose --profile tools run --rm migrate up`, check `/healthz` and the frontend, then `npm run test:e2e`. Expected: all pass.
- [ ] **Step 4: Commit** `test: create accounts through email verification (#153)`
