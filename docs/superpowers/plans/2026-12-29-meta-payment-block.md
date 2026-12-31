# Meta payment block alert: plan

**Goal:** owners and admins learn at once, by banner and email, when Meta blocks messages for a payment problem.

**Spec:** `docs/superpowers/specs/2026-12-29-meta-payment-block-design.md`. Built inline, task by task, tests first.

## Global constraints
- Trigger is Meta code `131042` only.
- Every query is scoped to the workspace. Agents never clear the alert and get no email.
- No balance, no payment in Relay, no automatic resend.

## Review focus
- A late failure for a message sent before the alert was cleared must not reopen it.
- Many failures at once open one alert and send one email to each admin.
- A free reply that arrives does not clear the alert; a delivered template sent after the block does.
- Moving to another WhatsApp account hides the alert of the old one.
- A person who stops being an admin before the email leaves does not get it.

## Task 1: backend
- Files: migration `000128_payment_alerts`, `support/payment_alert.go`, `support/meta.go`, `support/server.go`, `identity/email_templates.go`, tests in `support/payment_alert_test.go`.
- `payment_alerts(workspace_id PK, waba_id, blocked_at, cleared_at)`; `delivery_events.error_code`.
- `openPaymentAlert(ctx, tx, workspace, message)`, `updatePaymentAlert(ctx, tx, workspace, providerID)`, `clearPaymentAlert` on `DELETE /workspaces/{workspace}/payment-alert` (owner or admin).
- River job `payment_alert_email`, one for each recipient, queued in the same transaction.
- `GET /connection` adds `payment_blocked` for owners and admins, and `waba_id` stays as it is.
- Local simulation: a message with `[payment]` is refused with the code.

## Task 2: frontend
- Files: `components/payment-alert.tsx`, `lib/meta-billing.ts` with a unit test, `relay-app.tsx`, `inbox.tsx`, `lib/api.ts`, `e2e/payment-alert.spec.ts`.
- Banner on every screen with **Fix in Meta** and **I've fixed it**. The failed message explains the cause; agents are asked to tell an admin.

## Task 3: docs and verification
- `docs/openapi.yaml`, `docs/local-mvp.md`, `docs/meta-setup.md`, `docs/database-migrations.md` if it lists migrations.
- `go test ./...`, `go vet ./...`, frontend typecheck, lint, unit tests, build, the new browser test, and Compose health.
- Rollback: `000128` down drops the table and the column. Open alerts are lost; messages are not.
