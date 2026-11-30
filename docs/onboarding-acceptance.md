# Issue 109 verification record

Scope: resumable setup and a first-conversation walkthrough. This record does
not certify real Meta signup, messaging or delivery (issues 110 and 111).

## Implementation and evidence

- Owner/admin entry: **Finish setting up your inbox** in the persistent sidebar;
  **Start guided setup** in Workspace settings.
- Saved business/timezone uses the existing profile API. The number-path choice
  is stored in that workspace's profile and survives later profile saves.
- Connection, received message and delivered reply are independent server
  milestones. Only messages attributed to the current connection mode and phone
  count; historical messages with no attribution do not certify progress.
- Failure, uncertainty, queued/provider-accepted sends and human confirmations
  do not certify delivery. The first conversation button opens its exact inbox
  ID, including when ordinary list filters would omit it.
- Local mode is labeled simulated, has no routable contact link and rejects
  outbound Meta requests. For live manual connections, a contact link uses
  Meta's display number, never its internal phone ID. The display field is
  documented in [Meta's official API collection](https://www.postman.com/meta/whatsapp-business-platform/request/e9ady51/get-phone-numbers).
- An optional invitation entry appears after successful conversation delivery.
  Invitations and assignment reuse the existing team features.

## Automated verification (2026-11-30)

Backend PostgreSQL integration tests use disposable databases, including
rollback/reapply of migration 000012. `go test ./...` and `go vet ./...` passed.
New coverage checks successful simulation, repeated inbound deduplication,
sign-out/sign-in persistence, invalid input, failed and uncertain sends, human
confirmation, accepted versus delivered/read states, local/live separation,
restricted-agent access and second-workspace isolation. Provider contract tests
check display-number persistence and contact-link normalization.

Frontend unit tests, typecheck, lint and the production build passed. OpenAPI
lint passed with the existing missing-license warning. Compose build/start,
`/healthz` and frontend HTTP 200 were checked. All 11 existing browser regressions
passed in the full run. The added onboarding test then passed in 13.8 seconds
after correcting its mobile navigation selector; the product's radio-save and
text-wrapping defects found in earlier runs were fixed. Thus all 12 scenarios
have passed locally. CI runs the complete suite again on the PR.

Initial CI run 213 passed onboarding and the other implementation checks, but
the password-reset regression exhausted the shared 20-auth-requests/minute
budget. Its captured page showed `Try again shortly`. That test now follows
the server's bounded `Retry-After` before retrying the visible reset action;
the application rate limit is unchanged. The subsequent PR run is authoritative.

Visual artifacts: `frontend/test-results/onboarding-desktop.png`,
`onboarding-mobile-390.png` and `onboarding-mobile-320.png` (ignored local files;
CI uploads the browser-acceptance artifact). These are automated walkthrough
screenshots, separate from the independent manual acceptance below.

The new browser walkthrough covers visible signup/workspace creation, profile
save, unsupported paths, refresh and login resume, keyboard radio selection,
simulation, the correct conversation, a failed reply followed by delivery,
read-error recovery, 390px/320px layouts and an isolated second workspace.
The existing two-agent journey covers invite acceptance in an independent
browser context, assignment and continued replies.

## Independent manual walkthrough: pending

The browser control host reported `The browser access host is unavailable`.
Native Chrome accessibility reads worked, but navigation/input attempts did not
produce observable navigation. No independent manual walkthrough is claimed.
Keep the PR draft and issue 109 open until the remaining checks are recorded:

1. In a fresh browser profile, create a local owner/workspace and use the guided
   business → simulated connection → inbound → reply → delivery controls.
2. Leave halfway, refresh and sign out/in; confirm saved values and no replay.
3. Confirm connected-without-inbound, failed and uncertain replies remain
   incomplete. Exercise visible retry/recovery controls.
4. Invite an agent after delivery; accept in a second browser profile, assign
   the conversation and continue support. Confirm restricted-agent and separate
   workspace boundaries.
5. Check desktop/mobile layout, keyboard focus/navigation and readable labels.

Schema, upgrade and rollback instructions are in [local-mvp.md](local-mvp.md).
