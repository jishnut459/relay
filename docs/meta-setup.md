# Official Meta integration: credential setup and acceptance

The local demo uses the fake adapter exclusively. Live mode uses the official
WhatsApp Cloud API at `https://graph.facebook.com`; it never automates WhatsApp Web.

For a Meta test account, follow Meta's [Cloud API setup](https://developers.facebook.com/docs/whatsapp/cloud-api/get-started)
and [Embedded Signup](https://developers.facebook.com/docs/whatsapp/embedded-signup/)
documentation. Meta permissions, app review and business verification depend on the
account and distribution model. Owners and admins can start guided signup for a dedicated
number or an eligible WhatsApp Business app number. Advanced manual connection is available for a supported number
that is already registered with Cloud API.

### Embedded Signup v4 prerequisites

Before live acceptance, confirm the operator is an approved Meta Tech Provider or
Solution Partner and that its app has the necessary review and Advanced Access.
Create a Facebook Login for Business configuration with the Embedded Signup login
variation and the Cloud API product. Meta identifies `whatsapp_business_management`
and `whatsapp_business_messaging` as the required Cloud API permissions. Set the
app ID and configuration ID in the live environment. Enable Client OAuth Login,
Web OAuth Login, Enforce HTTPS, Embedded Browser OAuth Login, strict redirect URIs
and Login with the JavaScript SDK. Configure the exact
HTTPS hosting domain and valid OAuth redirect URIs in Meta's app settings. Subscribe
the app to `account_update` as well as the messaging webhook fields and verify the
HTTPS callback. See Meta's [v4 requirements](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/version-4)
and [implementation guide](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/implementation).

These are external prerequisites, not evidence of approval or eligibility. After
the popup, Meta requires server-side code exchange, WABA webhook subscription and
phone registration using a six-digit two-step verification PIN chosen and retained
by the customer. See [Meta's onboarding steps](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-customers-as-a-tech-provider).
Account connection, first inbound message and first delivered reply remain separate
acceptance milestones. Customer payment obligations to Meta are separate from the
SaaS subscription.

Create a Meta business app with WhatsApp, provision a test phone and WABA, and use
a system-user token with the WhatsApp management/messaging permissions required by
your app. The customer retains ownership of the WABA and pays Meta charges directly.
Configure an HTTPS callback at `/webhooks/meta` and subscribe to the `messages` field.
Set the following on the API and every worker using the same values:

| Setting | Value |
|---|---|
| APP_ENV | A non-local value such as `production` (fake endpoints are absent) |
| APP_ORIGIN | Exact HTTPS frontend origin |
| CREDENTIAL_KEY | Base64-encoded cryptographically random 32-byte encryption key |
| META_APP_SECRET | Meta app secret for webhook HMAC verification |
| META_VERIFY_TOKEN | Random webhook challenge verification token |
| META_GRAPH_VERSION | Explicit supported Graph version, in `vNN.0` form |
| META_APP_ID | Public ID of the same Meta app that owns the app secret and webhook |
| META_EMBEDDED_SIGNUP_CONFIG_ID | Public ID of the Cloud API Embedded Signup v4 configuration for that app |
| SMTP_ADDR | API only: reachable SMTP relay for reset/invitation emails |
| SMTP_MODE / SMTP_FROM | API only: `starttls` or `tls` and a verified sender |
| SMTP_USERNAME / SMTP_PASSWORD_FILE | API only: paired SMTP credentials; see [email setup](live-infrastructure.md#configure-email-delivery) |

The local Compose file deliberately hardcodes local mode. Use a separate environment
configuration for live acceptance. The [live infrastructure stack](live-infrastructure.md)
provides HTTPS, isolated storage/secrets and recovery tooling without a business
account. Never paste live credentials into the local demo.
Owners/admins can open **Workspace → Prepare a real WhatsApp connection** without
credentials. The checklist reports service configuration only: HTTPS origin,
credential encryption, app secret, webhook verification token and explicit Graph
version. It never calls Meta or returns secret values. Local mode cannot be ready
for live credentials. A configured Graph version must still be checked for current
Meta support; the checklist validates its format, not its lifecycle.

In **Inbox setup**, select **Connect WhatsApp**. Meta guides you through the
flow for the number you enter.
Allow the popup, grant both permissions and click **Finish**. Choose and retain
your six-digit two-step verification PIN when Relay prompts for it. Relay binds
the return to your workspace and sign-in session for 30 minutes, exchanges the
code immediately, verifies the token's new account grant and matches the phone
against that account. Relay confirms the app subscription and Cloud API phone
status before saving or replacing a usable connection.

Reload in the same signed-in browser to continue from the last completed step.
If code exchange was interrupted, start a new signup. After an interrupted
registration, select **Check registration**. Relay checks Meta before allowing
another registration. If Meta reports an existing registration after an expired
attempt, have an authorized operator verify the account, callback and number in
WhatsApp Manager before using the supported manual path. Use WhatsApp Manager
to review any account restrictions or required payment method. Relay does not
verify payment setup as part of connection.

The advanced manual form accepts phone number ID, WABA ID and access token in non-local
mode once server configuration is ready. The backend checks the selected WABA's
phone-number list before subscribing it, requires `success: true` from the
subscription call, encrypts the token using AES-GCM and returns only connection
metadata. Pagination is bounded to ten pages of 100 phones with a 30-second overall
deadline. Cursors are encoded and used against the fixed Graph host; arbitrary
provider next URLs are never followed. Failure leaves an existing connection intact.
An account/token/permission rejection returns 422, incomplete service setup or
another workspace's phone association returns 409, an unconfirmed subscription
returns 502, and transient/rate-limit errors return 503 (Retry-After for rate limits).
Raw provider bodies and tokens are not included in these responses.

Disconnect erases the token and blocks
future sends/events locally. It does not remove the app from Meta's WABA subscription;
manage that subscription in Meta when decommissioning an account.

GET challenges must match the configured token. POST webhooks verify
`X-Hub-Signature-256` against the exact raw request bytes with a constant-time HMAC
comparison before persisting. Accepted payloads and individual provider message IDs
are deduplicated. Delivery updates are monotonic and can arrive before a send's
provider ID is committed. See Meta's [webhook verification reference](https://whatsapp.github.io/WhatsApp-Nodejs-SDK/api-reference/webhooks/start/).

Free-form replies require a customer message within 24 hours, checked both when
queued and before a provider send. Outside that window, select a currently approved
template from the WABA. The adapter supports approved body/footer templates with
up to 20 positional text parameters (`{{1}}`, `{{2}}`, in contiguous order). Each
value must be a nonempty single line of at most 1024 UTF-8 bytes, and the rendered
body/footer must fit 4096 bytes. The inbox shows required inputs and a preview;
the server renders the stored message and persists the ordered values before
queueing. Template choices distinguish the language even when names match.

Approval, parameter shape and rendered content are rechecked by the worker before
sending. Changed/revoked templates fail visibly and require a refreshed selection
and new reply. No template parameters are inferred from arbitrary client text.
Named variables, headers, buttons, currency/date objects and carousel/flow templates
remain unsupported. Template discovery currently reads the first 100 WABA templates;
bounded pagination and a full template-management interface remain pending.
The text component shape is cross-checked with Meta's
[template send endpoint](https://www.postman.com/meta/whatsapp-business-platform/request/o65u5m5/send-message-template-text)
and [official SDK types](https://github.com/WhatsApp/WhatsApp-Nodejs-SDK/blob/main/src/types/messages.ts).
That SDK is archived; actual account/version compatibility remains live acceptance.
Uploads are authenticated and scoped; outbound PNG/JPEG/PDF media is uploaded to Meta
before sending. Supported inbound attachments up to 16 MiB are persisted
as messages immediately, then downloaded by durable River jobs. Metadata lookup
includes the receiving `phone_number_id`. Downloads use fresh Meta metadata on each
attempt, allow only HTTPS `lookaside.fbsbx.com/whatsapp_business/attachments/`, reject
redirects, and verify declared size, sniffed MIME and SHA-256 before storing bytes.
No token or temporary URL is returned to the browser. The host restriction is an
application policy and must be checked against the actual account's download URL
during live acceptance; unexpected destinations fail visibly.

The inbox shows pending, failed and unsupported attachment states. Transient failures
retry four times; a member can retry a failed attachment after reconnecting. Downloads
remain tenant-scoped and recheck connection status/credentials before saving. Pictures,
stickers, voice messages, audio, video, PDF, text, CSV and Office files are supported.
For other formats and files over 16 MiB, the message remains visible with an
explanation. Shared places and contacts, and the message a customer replied to, are
shown in the chat. The local simulator can attach a
workspace-owned upload without calling Meta. Endpoint shapes are checked against
Meta's official [media lookup](https://www.postman.com/meta/whatsapp-business-platform/request/ptjyi84/retrieve-media-url)
and [download](https://www.postman.com/meta/whatsapp-business-platform/request/zsq66eh/download-media)
collection; real downloads remain live acceptance.

## Live acceptance still required

Run this walkthrough for [#111](https://github.com/jishnut459/whatsapp-saas/issues/111).
The guided signup scenario also supplies the live signup evidence for
[#110](https://github.com/jishnut459/whatsapp-saas/issues/110). Use a fresh workspace
and synthetic content throughout, including invitation accounts and test files.

### Prepare staging and the Meta account

1. **Staging operator.** On an authorized Linux host, check out the full SHA of
   the verified `main` release and set `APP_RELEASE` to that SHA. Follow the
   [live infrastructure runbook](live-infrastructure.md) for independent staging
   data and secrets, public DNS and trusted HTTPS. For an existing staging stack,
   take an encrypted backup and complete the restore drill before upgrading.
   Run `node scripts/live.mjs config`, `node scripts/live.mjs up`, and
   `node scripts/live.mjs status` from the checkout. Check that the public frontend
   loads, `/healthz` returns `200`, login uses a Secure session cookie, and the
   authenticated inbox events stream opens. Verify inbox updates during the first
   handset send. Keep Mailpit on the private Compose network and retrieve test
   invitation links through authorized host access.
2. **Meta app administrator.** Confirm Tech Provider or Solution Partner
   eligibility, app approval and Advanced Access for both WhatsApp permissions
   in the [Embedded Signup prerequisites](#embedded-signup-v4-prerequisites).
   Start review for any missing approval. Configure Facebook Login for Business
   with the v4 variation and exact staging HTTPS origin and OAuth settings. In
   Meta, verify `https://<staging-host>/webhooks/meta` and subscribe to `messages`
   and `account_update`. Start with `META_GRAPH_VERSION=v24.0`, which the provider
   fixtures use and Meta lists as supported. Confirm the app's selected Graph
   version and webhook configuration in the dashboard before the run.
   [Meta Graph API version lifecycle](https://developers.facebook.com/docs/graph-api/changelog/versions/)
3. **Test business owner.** Prepare an authorized business account, a new
   dedicated number that can receive its verification code, and a separate,
   opted-in WhatsApp handset. The owner handles any payment setup in WhatsApp
   Manager, chooses and retains the PIN, and authorizes all test sends. Use separate
   browser profiles for the owner, an assigned-only agent, a restricted agent and
   another workspace's owner. After signup, submit a simple Utility template for
   approval if the connected account lacks a suitable approved template.

### Execute the live walkthrough

1. **Guided signup.** In the fresh owner profile, register, create a workspace,
   save business details and select **A new dedicated number**. Start the Meta
   popup, cancel, then restart it. Complete Meta authorization and reload in the
   same signed-in browser at the PIN step. The owner supplies the PIN in Relay.
   Observe server-confirmed account access, phone registration and webhook
   subscription before **Account connected** appears. In the onboarding response,
   confirm `account_connected` is true and both message milestones are false.
2. **Inbound, reply and delayed delivery.** Set the default team's routing mode
   to **Team queue** without working-hour restrictions. Send one synthetic text
   from the handset. Check the live inbox update, correct workspace and team queue,
   one message after reload, and only **First message received** advancing. Take
   the handset and all its linked WhatsApp clients offline. Send one owner reply
   and observe pending or sent with **First reply delivered** still incomplete.
   Reconnect the handset. Match the handset receipt and authentic signed
   `delivered` or `read` callback to the same outbound message. Verify that this
   callback advances **First reply delivered**. Record the handset and callback
   observations separately. [Meta WhatsApp webhooks](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview)
3. **Webhook replay.** Record Meta's successful challenge and genuine inbound
   and delivery webhooks. In isolated staging, obtain the raw bytes and signature
   of the synthetic inbound event through authorized private capture. If only the
   persisted JSON envelope is available, serialize it once and compute its HMAC
   in memory with the staging app secret. POST the selected bytes and matching
   `X-Hub-Signature-256` twice. Expect `200` each time, one inbox message and one
   routing outcome in the conversation audit. Repeat with a captured delivery
   event. If an earlier `sent` event is available, replay it after delivery and
   verify the delivery state holds. Send the same bytes with an invalid signature
   and expect `401` with no inbox or delivery changes.
4. **Media and access.** Receive and send one synthetic file of each type, PNG,
   JPEG and PDF, each under 5 MiB. Check inbound ready state, authenticated download
   and the response `Content-Type` for each file. Confirm each outbound file opens
   on the handset and has a matching delivery status callback. Invite and assign
   the assigned-only agent and verify access, then hand off the conversation and
   verify that access is removed. In each restricted browser profile, use its own
   authenticated session to request the owner's conversation, messages, audit and
   inbound media directly. Expect `404` for the restricted agent and former
   assignee. Expect `403` for the second owner's requests against the original
   workspace and `404` using the foreign resource IDs under their own workspace.
   Use the workspace API paths
   `/conversations/{conversation}`, `/conversations/{conversation}/messages`,
   `/conversations/{conversation}/audit`, and `/media/{media}` relative to
   `/api/v1/workspaces/{workspace}`. Verify owner access with the same resource
   paths as a control.
5. **24-hour window.** Record the UTC time of the final inbound message and wait
   at least 24 real hours without any further inbound message in this conversation.
   Verify that the composer requires a template. In the owner's browser session,
   POST a free-form `body` and fresh `client_key` to the conversation's messages
   endpoint with `Content-Type: application/json` and `X-CSRF: 1`, using the staging
   origin. Expect `409` with the expired-window response. Send the approved simple
   template in the inbox and confirm handset receipt and a matching signed callback.
   Send a fresh handset message and verify a free-form reply is available again.
   [Meta customer service windows](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages#customer-service-windows)
6. **Revocation and reconnect.** With an open service window, revoke the test
   integration's WhatsApp permissions and attempt one synthetic reply. Record the
   visible failure and a redacted provider error. Reauthorize the same number under
   the same business. Disconnect in Relay, then check that a new reply is blocked
   and that a fresh handset event reaching the webhook does not enter the inbox.
   Reconnect the existing registered number through the supported connection
   settings. Verify a fresh handset message and successful reply with callback,
   retained history, and no retry of the failed message.
7. **Uncertain send.** Use a naturally ambiguous send if its pending interval can
   be observed. Otherwise, use a temporary staging-only fault scoped to a single
   synthetic reply. Let its Graph POST run once, discard the accepted response
   before Relay records it, and hold its matching signed callback before the Relay
   handler. Route unrelated requests normally. Observe **Delivery uncertain**, a
   blocked second reply (`409`), and one Graph send attempt. Check receipt on the
   handset, use **Resolve delivery → Recipient confirmed receipt**, and record
   the manual confirmation separately. Release the original callback with its
   signature and bytes intact. Check that it reconciles the original inbox row
   and advances provider delivery state without a resend. Remove the fault setup,
   restore the pinned release and repeat a clean send with handset and callback
   confirmation. Use the [reconciliation guidance](#uncertain-sends-and-reconciliation)
   to distinguish a human confirmation from provider delivery.

### Live acceptance results

Record each observation in UTC with the exact deployed build SHA and the app's
confirmed Graph version. Use a row for each scenario, including a partial result
when a dependency is blocked. Publish only redacted state changes, status codes,
counts, error categories and corrective actions. Keep phone numbers, account and
message IDs, invitation links, credentials, PINs, message content and raw payloads
out of Git and GitHub. Correlate records privately and remove temporary captures
after verification.

The planned staging baseline is `3be30b0d3bbd945feefe99b33b3628ac3d9e3f6c`,
with Graph `v24.0` pending confirmation in the Meta dashboard. The preflight on
2026-12-01 at 16:54 UTC found a loopback-only local configuration with no Graph
version, app ID or signup configuration ID. The live run awaits an authorized
staging host and an eligible WhatsApp Business account and number.
See the [merged signup release](https://github.com/jishnut459/whatsapp-saas/pull/126)
and its [credential-free verification](https://github.com/jishnut459/whatsapp-saas/actions/runs/46691587600).

| Scenario | Result | Observed at (UTC) | Deployed SHA | Graph version | Expected behavior | Observation or blocker |
|---|---|---|---|---|---|---|
| Guided signup | Blocked | — | — | — | Cancel and resume, then server-confirmed connection only | Awaiting HTTPS staging, approved app and eligible number. |
| Inbound, reply and delayed delivery | Blocked | — | — | — | One routed inbound, then separate handset receipt and matching signed callback | Awaiting connected number and separate handset. |
| Webhook replay | Blocked | — | — | — | Meta challenge, one message and route across replays, no status regression, invalid signature rejected | Awaiting genuine staging events. |
| Media and access | Blocked | — | — | — | PNG, JPEG and PDF in both directions, verified MIME, invitation and access denial after handoff and across roles/workspaces | Awaiting live account and isolated test profiles. |
| 24-hour window | Blocked | — | — | — | Free-form `409` after 24 hours, approved template delivered, new inbound reopens replies | Awaiting live inbound and an approved template. |
| Revocation and reconnect | Blocked | — | — | — | Visible failure, disconnect blocks sends and ingestion, reconnect preserves history | Awaiting approved test integration and test number. |
| Uncertain send | Blocked | — | — | — | Single Graph send, manual resolution and genuine callback reconcile the same message, clean send after fault removal | Awaiting live reply, a genuine callback and a controlled fault if needed. |

Review the redacted evidence against every acceptance criterion in #111 and rerun
affected scenarios after a product fix. Keep the issue open while any required
scenario is blocked, failed or unverified. After required checks pass and the
verified increment is merged, close the issue manually once the live evidence has
been reviewed.

Credential-free contract tests cover success, pagination, wrong-account phones,
expired tokens/permissions, provider throttling/timeouts, malformed responses and
failed subscriptions. Disposable PostgreSQL tests verify roles, workspace isolation,
encrypted token persistence, unchanged credentials after failure, and rejection of
live credentials locally. The endpoint shapes are cross-checked against Meta's
[official Cloud API collection](https://www.postman.com/meta/whatsapp-business-platform/documentation/wlk6lh4/whatsapp-cloud-api?entity=folder-3880d23a-495c-4c5e-9146-2d9db8afb629).
Signup tests use mocked Meta responses and exercise account/phone mismatch,
interrupted requests, repeated returns, expiry and session/workspace isolation.
The credential-free integration test also takes the resulting connection through
the callback challenge, invalid signature rejection, signed inbound replay and a
queued reply. A mocked Graph send response leaves the reply milestone incomplete
until the matching signed delivery webhook is processed.
Live account eligibility and delivery need independent acceptance evidence.

### Migration and rollback

Apply migration `000118_embedded_signup` before deploying the API and worker.
It adds a table for short-lived, session-bound attempts. Pending access tokens
are encrypted with `CREDENTIAL_KEY`. Completion, cancellation and logout clear
pending credentials, and a periodic job clears tokens after expiry. The PIN
and authorization code are never stored. To roll back, stop the new API and all
workers, remove queued `support_signup_prune` jobs, roll back migration 118
while it is the latest migration, and start the prior release. This drops
attempt progress only. Existing connections and conversations are retained.
Meta-side registrations and subscriptions require separate review in WhatsApp
Manager. A backup may retain encrypted attempt data until its normal retention
window ends.

## Why a message failed

When Meta refuses a message or reports a failed delivery, the chat shows the reason
and what to do next. The texts are in `backend/internal/support/failure_reason.go`.
A code without a text shows its number, which you can look up in Meta's
[error codes](https://developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes/).
Messages that failed before this version keep their old text.

## Payment problems at Meta

Meta refuses messages with code `131042` when it cannot charge the WhatsApp account.
It does not say whether the balance is empty or the payment method is missing or
failing, and it has no API for the balance. Relay then shows owners and admins a
banner, emails each of them once, and links to the account's billing page at Meta.

The alert ends when Meta reports a template, sent after the block, as sent,
delivered or read, or when an owner or admin selects **I've fixed it**. Refused
messages are not sent again. A real refusal still needs live acceptance.

## Uncertain sends and reconciliation

Before the live message POST, the worker commits a `sending` intent with the
original phone. A network error, server error, malformed success response or
reclaimed in-flight job becomes `uncertain` and is not automatically resent.
Explicit HTTP 429 rejection remains retryable; definite other 4xx responses fail.
Metadata/template lookups and media uploads can still retry because they do not
deliver a customer message. This prioritizes duplicate prevention and may require
manual verification even when a crash happened before the request left the server.

Requests carry `biz_opaque_callback_data=support:<message UUID>`. A signed status
callback can bind a missing provider ID only when workspace, original phone,
recipient and recorded intent all match. Delivery events are deduplicated by
provider ID, state **and phone**, so an unrelated phone cannot consume a legitimate
callback. Read/delivered states survive a later timeout response; positive callbacks
clear uncertainty. The correlation field is also described in the first-party
[AWS messaging integration documentation](https://docs.aws.amazon.com/social-messaging/latest/userguide/managing-event-destinations-generated.html).
Direct Meta callback echo/format on the selected Graph version still requires
live acceptance; this is not a provider idempotency key or exactly-once guarantee.

While an earlier delivery is uncertain, new replies are blocked for that
conversation. Private notes remain available. Use **Resolve delivery**, check the
recipient or provider records, then record **Recipient confirmed receipt** or
**Confirmed not sent**. The action is tenant-authorized and audited; human receipt
confirmation has its own `confirmed` state and never fabricates a Meta receipt.
Resolution does not send anything. If the teammate is mistaken, a later new reply
can still duplicate the original. Matching delayed callbacks may reconcile the
original after manual resolution. Inspect both records before further action.

## WhatsApp template management acceptance

The follow-on WhatsApp template work is tracked in [#123](https://github.com/jishnut459/whatsapp-saas/issues/123), after live onboarding acceptance in [#111](https://github.com/jishnut459/whatsapp-saas/issues/111). The connected Meta account needs `whatsapp_business_management` and access to manage templates on the selected WABA. Continue using `whatsapp_business_messaging` for delivery. Use the isolated live environment and an authorized test recipient for the [template acceptance walkthrough](whatsapp-templates.md#live-meta-acceptance).
## Embedded Signup v5 and Coexistence

Open **Connect WhatsApp** in Inbox setup or Settings. Meta determines the flow
from the number entered. Relay verifies the v5 Messaging account against the
newest management grant and verifies the phone with Graph. A fresh Cloud API
number requires a registration PIN. An eligible WhatsApp Business app number
keeps its app access and completes without a registration PIN. Legacy attempts
can still finish through the existing endpoints.

Enable the `messages`, `account_update`, `smb_app_state_sync`,
`smb_message_echoes`, and `history` webhook fields before staging acceptance.
Relay requests contacts and history promptly after activation. Meta sends past
messages only when the business grants permission. Keep the WhatsApp Business
app open during sync. Relay currently imports one-to-one messages with phone
numbers and shows placeholders for unsupported media types from the app. Meta
may unlink companion devices during setup and does not synchronize group chats.
Use **Settings ? Account ? Business Platform ? Disconnect Account** in the
WhatsApp Business app to remove Cloud API access. Relay digests the signed
account removal event and disables the affected connection.

Migration `000119_coexistence_signup` adds the signup type, v5 account candidates,
and connection sync state. Stop API and worker processes before a schema rollback,
and remove queued `support_coexistence_sync` jobs if rolling back to a build that
has no such worker. Apply the matching down migration and restore the prior
release. Verify a dedicated number and a Coexistence number on the deployed
build before treating either path as live-accepted.
