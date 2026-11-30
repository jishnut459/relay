# Local MVP implementation handoff

## Active checkpoint: resumable inbox setup (2026-11-30)

Issue [#109](https://github.com/jishnut459/whatsapp-saas/issues/109), branch
`feat/109-resumable-inbox-setup`. This is delivery 1 in [BACKLOG.md](BACKLOG.md).
Owners/admins have saved number-path guidance and independent connection,
received-message and delivered-reply milestones, a clearly simulated local
walkthrough, exact-conversation navigation and optional team invitation.
The shared business profile, simulator and existing inbox/team controls are reused.

Migration 000012 adds display-number and message connection attribution. Older
unattributed messages do not certify progress. There are no dependency or
environment changes. [Local setup and rollback](local-mvp.md#demo-journey) and
the [verification record](onboarding-acceptance.md) cover the changes.

Keep the feature PR draft and issue open while independent manual acceptance is
pending. The browser control host was unavailable; native accessibility reads
worked but input did not produce navigation. Automated evidence is recorded
separately and must not be described as a completed manual walkthrough.
Embedded Signup is delivery 2 (#110); live-account acceptance is delivery 3 (#111).

## Authenticated SMTP checkpoint (2026-11-13)

Branch `feat/authenticated-smtp`, based on merged PR #96. The user selected
authenticated SMTP and a configurable sender. Identity recovery and workspace
invitations share one validated mailer, with required STARTTLS or implicit TLS,
verified certificates, optional paired AUTH PLAIN credentials, configurable From,
15-second cancellation-aware deadlines and sanitized errors. Plaintext is local
only; non-local capture is restricted to private `mailpit:1025`. DATA must be
acknowledged; a failed QUIT after acceptance does not cause a duplicate-send retry.

The live stack mounts `SMTP_PASSWORD_FILE` into API only. Initialization creates
an empty password file; `node scripts/live.mjs prepare-mail` upgrades existing
state without replacing credentials or keys. No schema or dependency change.
[Email setup and rollback](live-infrastructure.md#configure-email-delivery)
documents sender/domain verification, secret reload and provider acceptance.

Full Go tests with disposable PostgreSQL databases and vet passed. Local TLS
fixtures cover authentication in both modes, certificate/downgrade/auth failures,
DATA rejection, lost QUIT, injection and cancellation. Runtime tests verify shared
configuration and that the worker needs no SMTP credentials. Frontend tests,
typecheck, lint and production build passed. Local and live Compose validation,
build/start/health checks passed; all four browser journeys passed in 1.2m.
An initial two-agent run pressed Enter on a tag while its submit button was still
disabled by the preceding send. The preserved trace in ignored
`artifacts/smtp-browser-check/` showed no tag PATCH request. The test now clicks
the button, waiting for it to enable; no product behavior was changed for this.
OpenAPI validation passed with the existing license warning. Infrastructure backup
unit tests and a live-stack encrypted backup/disposable restore at schema 7 passed.
The feature PR remains the authoritative CI/merge gate.
The HTTPS smoke checks configured sender and origin for captured invitations and
password resets without exposing Mailpit or making external SMTP calls. Real
provider inbox delivery remains unverified because no credentials are supplied.

## Merged inbox refresh reliability (2026-11-13)

PR #96 merged at `b30949bf6cda5fc0cb5ef9fc5e211465d2b6093d` after Verify run 161
(`43344439363`) passed all five jobs. Head was
`1440d01642a95d0d367849dffcbb6e5678fedad6`. Issue #91 remains open for acceptance.

Branch `fix/inbox-refresh-ordering`, based on merged PR #95. The user explicitly
selected inbox reliability as the next priority. A deterministic browser regression
held an old open-list response until after close, then reproduced #91 by losing the
Reopen button (16.5s failed run). Evidence is under ignored
`artifacts/inbox-race-before/` (trace, screenshot, error context).

The fix gives list/history/selected-detail requests independent generations and
workspace/thread/filter scope checks. Selected conversation details now use a
tenant-authorized GET endpoint independently of list filters, so another agent's
close/reassignment still refreshes an omitted row. Mutations invalidate older reads
and preserve the confirmed status. Selection changes reset history/drafts before
paint. Pagination, audit, uploads and delayed send completion cannot overwrite a
newly selected thread. Duplicate initial message fetches were removed.

The regression now covers close/reopen, delayed history during thread/workspace
switches, delayed list responses after filter changes and visible backend errors.
The existing two-agent journey also checks the owner's Reopen action after the
agent closes the thread. Full Go tests/vet and scoped endpoint tests passed;
frontend tests/typecheck/lint passed after replacing cleanup counter access with
stable invalidation callbacks. The warning-free production rebuild, HTTP smoke
and OpenAPI lint passed. All four local browser tests passed in 1.1m; the dedicated
stale-response regression passed in 14.6s after the baseline failed on Reopen.
The final error assertion targets the alert including its Retry button. CI remains
the checkpoint gate; use the feature PR for authoritative merge/CI status.

## Remaining after this checkpoint

- Credentials/account acceptance is still unavailable. Verify public DNS/ACME,
  exact HTTPS origin, selected Graph version, real WABA/phone/token permissions,
  signed incoming webhooks, attachments/templates/delivery and opaque correlation.
  Never claim the live path is seamless solely because mocked/local checks passed.
- Hosted Embedded Signup is unimplemented. Credential-based owner/admin connection
  exists; guided multi-customer signup needs a real app/configuration and current
  official-contract review, single-use workspace-bound state and code exchange.
- Extend named/richer templates and pagination beyond 100, plus inbound formats
  beyond PNG/JPEG/PDF and 5 MiB. Keep clear unsupported states until implemented.
- External SMTP provider delivery acceptance, worker/queue monitoring and alerts,
  off-host encrypted backup transfer/retention, credential-key rotation and a
  production security/operations review remain pending. Current live infrastructure
  defaults to private Mailpit capture and a single Docker host.
- Billing, campaigns and commerce integrations remain later product phases.
  Keep the shared inbox/WhatsApp path ahead of advanced chatbot redesign.

## Merged send recovery (2026-11-13)

PR #95 merged at `69e518c0acfcab78c9aa1f64ad7480e0011618ea` after Verify run 159
(`43341625654`) passed all five jobs. Head was
`01262b947ad1fd317418a939411d1f66b46b2cb2`.

Branch `feat/send-recovery`. Migration 000007 adds send intent time/original
phone and includes phone in delivery-event deduplication. Live external message
POSTs are preceded by a committed `sending` intent. Lost/5xx/malformed responses
and reclaimed in-flight jobs become `uncertain` with no automatic resend. Explicit
429 remains retryable; other definite 4xx fail. Matching callbacks use opaque
`support:<message UUID>`, verified workspace/original phone/recipient/intent, and
can bind the provider ID before the response is committed. Earlier positive
callbacks survive later errors. New replies are blocked until uncertainty resolves;
notes stay available. An audited confirmation dialog records a distinct human
receipt confirmation or confirmed-not-sent outcome, without sending anything.
Local `[uncertain]` exercises this without credentials. Idempotent client replays
return the accepted message even during uncertainty.

Targeted PostgreSQL tests passed for lost responses, crash recovery, callback-before-
response, duplicate/out-of-order events, wrong phone/recipient/workspace denial,
manual confirmation, explicit rejection and throttling. Full Go tests/vet,
frontend tests/typecheck/lint, Docker production build, HTTP smoke and OpenAPI lint
passed. npm exec twice reported ECOMPROMISED on cache locks; direct execution of
the existing pinned Redocly 1.27.0 passed (existing license warning). All three
browser journeys passed, including mobile confirmation gating and a new reply
after verified resolution; the screenshot was inspected. The API was rebuilt with
the latest idempotency fix before browser checks. CI remains the merge gate.
No live account was used. Local Compose schema is 000007.

Next: finish and merge this verified checkpoint, then reproduce/fix inbox request
ordering in #91 with delayed responses, selected-thread/workspace isolation and
two-agent close/reopen checks. Hosted Embedded Signup and broader production ops
remain pending. The user approved this sequence and selected the order-update demo.

## Merged template parameters (2026-11-13)

PR #94 merged at `451f7af6b5f8ef4339d97db9685c99da67aa655c` after Verify run 156
(`43338511608`) passed all five jobs. Head was
`39e7f6c332a6f13de042851534b6b66b554ae969`.

Branch `feat/template-parameters`, based on PR #93. Migration 000006
persists ordered `template_values` on messages. Approved body/footer templates
support up to 20 contiguous positional text variables, bounded single-line values
and server-rendered history. Inbox inputs show a preview and distinguish locale
when template names match. Workers refetch current templates and reject changed,
revoked or unsupported selections before sending. Fake mode includes `order_update`
with customer name and order ID, as explicitly selected by the user.

Validation/provider/PostgreSQL tests passed for invalid/missing parameters,
out-of-window template sending, persistence/idempotency, tenant denial, exact Meta
component payload and post-queue approval/content changes. Full Go tests/vet,
frontend tests/typecheck/lint, Docker production build, OpenAPI lint and HTTP smoke
passed. All three local browser journeys passed (onboarding/two-agent/attachments,
order template desktop/mobile preview/delivery, password reset). CI is the final
checkpoint gate until recorded in PR. Other template
formats and pagination beyond the first 100 entries are explicitly pending.

After merging this checkpoint, build ambiguous-send recovery: persist a send intent
before the external POST, prevent automatic resend after a crash/unknown outcome,
correlate signed delivery callbacks using an opaque message identifier (verify
current official Meta contract before implementing), and expose reconciliation in
the inbox. Test timeout after provider acceptance, restart before/after response
persistence, callback-before-response, duplicate/out-of-order callbacks, definite
rejections and cross-tenant correlation. Keep fake and live behavior interchangeable.
Then resolve the known inbox request-ordering race in #91 with deterministic tests.
Hosted Embedded Signup, SMTP delivery, monitoring and off-host backup retention
remain beyond these checkpoints. No business credentials are available.

## Merged inbound attachments (2026-11-13)

PR #93 merged at `142832b38b43aa61fc416aa860928704f6552f94` after Verify run 153
(`43336325338`) passed all five jobs, including browser and migration rollback/
reapply plus live HTTPS/backup/restore verification. Head was
`65f58f540139d3e3b826101cc29915c8f5b4046e`.

Branch `feat/inbound-media`, based on merged PR #92. Migration 000005
adds private source JSON and public media state/failure columns to messages.
Signed inbound media is accepted durably before any provider call; River jobs
download PNG/JPEG/PDF up to 5 MiB with phone-scoped lookup, fixed trusted HTTPS
host/path, no redirects, size/MIME/checksum checks and connection revalidation.
Four transient attempts, visible terminal/unsupported states, tenant-scoped retry
endpoint and authenticated downloads are implemented. Fake inbound accepts a
workspace-owned upload, and the simulator/browser journey includes a customer PDF.

Targeted mocked-provider and disposable PostgreSQL tests passed, including webhook
replay/dedup, retry/reconnect, revoked/expired credentials, throttling, malicious
URLs/redirects, bad hashes/size/type, tenant isolation and disconnect during fetch.
Full Go tests/vet and frontend tests/typecheck/lint passed. Docker production build,
API/frontend smoke and OpenAPI lint passed. Both local browser journeys passed in
54.5s, including the customer PDF, two-agent support, responsive views and password
reset. An earlier browser invocation ran before frontend startup and failed with
connection-refused; it was rerun only after both HTTP smoke endpoints returned 200.
CI remains the final gate until recorded in PR.
No live Meta account/credential was used. Other inbound formats remain unsupported.

Next after merging this checkpoint: template parameters, then ambiguous-send
recovery, per the user's approved order. Issue #91 inbox refresh remains open.
User asks to build without business credentials, commit/PR/merge verified steps,
give periodic updates and document the remainder before context compaction.

## Merged live infrastructure (2026-11-13)

The user's priority is now building infrastructure before live-account testing.
They cannot supply a Meta business account yet. They approved this next order:
inbound attachments, template parameters, then recovery from uncertain sends.
Keep shared inbox reliability ahead of an advanced automation-editor redesign.

PR #92 merged at `7cadff78401abe77e881f641c7243c5222b9c7cd` after Verify run 150
(`43333188827`) passed all five jobs. It adds the standalone
`deploy/compose.live.yaml`, Caddy HTTPS/webhook/SSE ingress, private services,
file-mounted runtime secrets, isolated persistent volumes, a cross-platform Node
operations wrapper, authenticated encrypted backups, disposable restore drills and
an optional daily systemd backup timer. See `docs/live-infrastructure.md`.

Local verification passed: Go tests with disposable Postgres/vet; backup
roundtrip, corrupt/wrong-key rejection and partial-file cleanup; live-mode HTTPS
smoke including secure cookies/CSRF/session revocation, absent fake routes,
unsigned webhook rejection and streamed SSE; actual encrypted pg_dump and restore
into a disposable database. Frontend tests/typecheck/lint/build, OpenAPI and the
existing browser/migration journey also passed CI. No live Meta secret/token, external send or deployment
was used. The local demo stack/volume was not changed. The smoke project is
`whatsapp-live-smoke` on loopback 18080/18443 with ignored config/state.

PR #88 (Meta readiness), #89 (README architecture) and #90 (Mermaid parse fix) are
merged. Issue #91 tracks intermittent inbox close/reopen refresh state; it remains
unfixed. Required CI may expose it again; do not mask failures with larger timeouts.

Remaining infrastructure work includes real SMTP delivery/configurable sender,
central monitoring/alerts, off-host backup destination/retention, credential-key
rotation, worker heartbeat and production security review. Current mail defaults
to private acceptance capture. Public DNS/certificate issuance and live account
acceptance remain unverified. Hosted Embedded Signup, template parameters and
ambiguous-send recovery remain pending. Inbound downloads are the active checkpoint above.

## User instructions

- Implement the supplied WhatsApp SaaS local MVP plan, preserving Go/Next/Postgres.
- Use shadcn/ui on the frontend.
- Commit verified increments, raise PRs and merge after required checks pass.
- Leave issues open until their full acceptance criteria are verified.
- Give periodic accomplishment/current-work checkpoints and solicit steering.
- Finish an ongoing unit and document remaining work before context compaction.

## Repository and merged work

Checkout: `C:\Users\jishn\Desktop\late-night-vibecode`, repository `jishnut459/whatsapp-saas`.
Workspace was initially empty; cloned the repository with user authorization.
Feature work is delivered through verified PRs; use `main` for continuation after merging.
PR #82 is now merged into main at `64b231cdb2cdec5bef3d4f145b7bd5c694a566b0`.
Its head was `922dda16cce5807ede31f9f36a29ad39da6c9752`, and Verify run 127
(`43284177962`) passed all backend/frontend/OpenAPI/Compose checks before merge.
Authentication adds session lookup, durable logout, expiring single-use reset tokens,
SMTP delivery, CSRF/origin protection and strict bounded request decoding.

PR #83 merged at `8b9256aa0298f78880a5e54a1d61d5e186a416a8` after Verify run 130
(`43287831884`) passed all backend, frontend, OpenAPI and Compose checks. Its head
was `a424003990ee4dae455ad7b222dbef8486b41e8a`.

PR #84 merged at `d652618c7f63164f34eaa1da0c56f50e5d77a01e` after Verify run 133
(`43289555868`) passed backend, frontend, OpenAPI, Compose and the Linux browser
acceptance journey. Its head was `8dc5b9d864ba230e78b4ce73d3d2c58beb305d58`.
The follow-up stream correction uses committed audit counts instead of sequence
maxima: a transaction committing a lower ID later must still notify SSE clients.
Its disposable PostgreSQL regression test failed before the fix and passed after,
alongside the full Go suite and vet. PR #85 merged at
`c399eb24b638d0fb011b631832be871f31a2dc7d` after Verify run 135 (`43290660960`) passed.

## Current implementation

- Migration 000004: tenant memberships/roles, invitations, profile, connections,
  contacts/conversations/messages/media, durable events, workflow drafts/versions/runs, audit.
- `backend/internal/support`: workspace-authorized REST API, AES-GCM credentials,
  fake/live Cloud API send paths, signed webhooks and dedup, River processing,
  retry/terminal states, service window and basic approved-template eligibility,
  assignment/availability/notes/tags/close/reopen/media, SSE, validated bot runtime.
- API embeds River workers; `cmd/worker` can run another durable worker process.
- Frontend: shadcn components from official registry (CLI cache failed), auth,
  workspace onboarding/invites/connections, responsive shared inbox, React Flow
  editor and simulator. Official component imports were rewritten to local aliases.
- Compose starts migration before API and adds local Mailpit. Production build runs.
- Lockfile generated from a clean dependency state; Node 22.20.0/npm 11.6.1,
  Go 1.25.3 pinned. PostCSS override 8.5.32 fixes runtime advisories under Next 15.
- `scripts/openapi.mjs` generates JSON-formatted YAML contract; it validates.
- See `docs/local-mvp.md` and `docs/meta-setup.md` for operation and limitations.

## Verification evidence and remaining work

Passed locally: authentication unit/Postgres tests; full Go tests/vet; disposable
Postgres local journey including rollback/reapply, memberships/roles/tenant isolation,
inbound dedup, bot handover, retries, terminal send failure, password reset SMTP and
session revocation. Journey passed three consecutive runs after conversation/message
lock-order deadlock correction. Full OpenAPI lint passes (license warning only).
Frontend build/typecheck/tests/lint now pass. Compose build/start and API `/healthz`
and frontend HTTP 200 passed. Timezone data is embedded in Go so Alpine can validate IANA zones.

Playwright passed the full two-agent journey in 8.8 seconds, including signup,
onboarding, local invitation acceptance, bot publishing/simulation/handover,
assignment, reply/read delivery, private notes, close/reopen and mobile navigation.
Desktop/mobile screenshots were inspected. Membership refresh, thread close/reopen,
mobile nav and new-message scroll/read fixes are included. CI run 133 repeated the
journey successfully on Linux and uploaded browser verification artifacts.

The local journey, worker restart, signed webhook replay, tenant/media isolation,
template eligibility, session/SSE revocation, migration lifecycle and frontend
checks are verified. The stream correction's CI/merge delivery gate is complete.

## Automation screenshot follow-up (2026-11-13)

The manual demo exposed hidden React Flow nodes. The previous browser journey
published/simulated successfully without asserting that the canvas was visible.
A new node-visibility assertion reproduced the failure. Preserve React Flow's
measured dimensions in controlled nodes so their handle bounds stay initialized.
The browser journey now checks nodes/edges and switching starter templates.

Ordinary browser tabs share cookies. Login/logout/password reset now notify other
tabs to reload their session and memberships; the initiating tab keeps its status
messages. Agents see an explicit read-only explanation and disabled editor controls
while retaining simulator access. Use separate profiles/incognito for two accounts.
Expanded browser acceptance also covers authenticated PNG attachments, tags,
transient retry/terminal failure, shared-tab role changes, and Mailpit password reset.
The focused branch is `fix/automation-canvas-and-session`; finish its browser and
CI checks before merging. PR #86 subsequently merged at
`41102bcd39408c1e2a39281ea5cf248697a8fcf7` after Verify run 137 passed.
Both expanded Chromium journeys passed locally in 18.6s;
Go tests (with disposable PostgreSQL databases)/vet, frontend unit tests/typecheck/
lint, Docker production build and health smoke also passed. Workflow canvas and
desktop/mobile inbox screenshots were inspected. Existing demo workspace/data
have not been altered.

## WATI-inspired UI follow-up

The user requested a modern competitor-style UI, chose WATI, and approved the
desktop preview. Branch `feat/modern-support-ui` updates the shadcn-based shell,
mint/emerald theme, compact header/navigation, conversation rows/bubbles/composer,
wide-desktop customer overview and smaller-screen contact dialog, auth, settings
and automation styling. Tablets now show list or conversation with back navigation.
No dependencies, backend, API or schema changed. See `docs/ui-design.md`.

Both Chromium journeys passed locally in 21.3s, including desktop customer panel,
tablet/mobile no-overflow and mobile contact-dialog open/close. Seven screenshots
(sign-in, workspace, automation, desktop/tablet/mobile inbox and mobile contact)
were inspected and copied to ignored `artifacts/modern-ui/`. Required Go tests/vet,
frontend unit tests/typecheck/lint and Docker production build passed. PR #87
merged at `8946ff389e4318b79a983f1580366fd09a3aa8fd` after Verify run 140
(`43299856675`) passed. The local stack
already serves the new UI; demo accounts/workspace are retained.

## Credential-free Meta preparation checkpoint

The user wants continued integration work without a Meta business account yet,
and explicitly requested a verified commit/PR/merge before context limits.
Branch: `feat/meta-connection-readiness`.

- Added owner/admin-only `GET /connection/setup`: configuration booleans, no
  secrets or Meta calls. Local mode never advertises live eligibility.
- Workspace includes a credential-free account/service preparation checklist.
  Live credential fields are gated on service readiness, bounded and cleared
  after successful connection. Agent access remains restricted.
- Live connection now enumerates the selected WABA's phones before subscribing,
  follows encoded cursors only against the fixed Graph host, caps pagination at
  ten pages and total verification at 30 seconds, and requires `success: true`.
- Invalid token/account/permissions, throttling, malformed responses, provider
  outages and phone ownership conflicts produce bounded, redacted errors. Failed
  reconnection preserves encrypted credentials. No schema/dependency changes.
- Mock-provider contracts and disposable PostgreSQL tests cover the above plus
  role/workspace isolation and local-mode rejection. Full Go tests/vet, frontend
  unit tests/typecheck/lint, OpenAPI lint and Docker production build passed.
  Both Chromium journeys passed in 22.9s, including the local preparation
  checklist and absence of live credential inputs. The readiness screenshot was
  inspected and API/frontend smoke passed. CI/merge are the final checkpoint gates.

Remaining after this checkpoint: hosted Meta Embedded Signup (SDK launch,
workspace-bound expiring single-use completion state, server-side code exchange,
verified account/phone registration, cancellation/retry UX and mocked contracts),
then real Meta app/permissions/webhook/message acceptance when credentials exist.
Do not implement an outdated SDK contract from memory: current official developer
documentation returned 429 during this session. Credential-connection endpoints
were cross-checked against Meta's official Postman collection. No real tokens,
business account, external messages or production deployment were used.

## Remaining work beyond the local demo

1. Implement and validate hosted Meta Embedded Signup using an actual approved app.
2. Verify live phone/WABA credentials, permissions, webhook signatures, text/media
   delivery, template approval and service-window enforcement with allowlisted test recipients.
3. Extend parameterized templates and automatic inbound media downloads if needed.
4. Resolve ambiguous live-send outcomes and validate credential rotation/recovery.
5. Treat billing, campaigns, production hosting and production operational readiness
   as later delivery phases. Keep tracking issues open until full acceptance.

Do not claim live Meta verification. Credential-based test connection exists; hosted
Embedded Signup/app review and actual credentials/approvals are still live acceptance.
Parameterized templates and automatic inbound media downloads are not implemented.
No paid service, deployment or real outbound message has been used.

## Environment notes

Most Node/Go/Docker execution needs `require_escalated` due Windows sandbox toolchain
and cache access. Node is `C:\nvm4w\nodejs\node.exe`; npm is adjacent `npm.cmd`.
PowerShell normal PATH cannot resolve it, but escalated calls can.
Git writes require escalation and `-c safe.directory=C:/Users/jishn/Desktop/late-night-vibecode`.
Use per-command `-c user.name=Codex -c user.email=codex@openai.com` for agent commits;
no global Git configuration was changed. GitHub connector tools work and are preferred
for PR operations. Their schemas can be discovered from ALL_TOOLS metadata.

Local Compose currently runs PostgreSQL :5432, API :8080, frontend :3000,
Mailpit :8025. DB URL for disposable tests:
`postgres://whatsapp:localdev_only_change_me@127.0.0.1:5432/whatsapp?sslmode=disable`.
Only test-created databases are dropped. Do not destroy the dev volume.

Keep `node_modules.previous`/`package-lock.previous.json`, test output and build cache
out of Git/Docker/TypeScript/ESLint. The generated dependency backup has been removed
after successful clean install. The old lock backup may remain ignored.
