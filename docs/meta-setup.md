# Official Meta integration: credential setup and acceptance

The local demo uses the fake adapter exclusively. Live mode uses the official
WhatsApp Cloud API at `https://graph.facebook.com`; it never automates WhatsApp Web.

For a Meta test account, follow Meta's [Cloud API setup](https://developers.facebook.com/docs/whatsapp/cloud-api/get-started)
and [Embedded Signup](https://developers.facebook.com/docs/whatsapp/embedded-signup/)
documentation. Meta permissions, app review and business verification depend on the
account and distribution model. The hosted guided Embedded Signup flow is a remaining
live-integration acceptance item; this MVP offers credential-based test connection.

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
| SMTP_ADDR | Reachable SMTP relay for reset/invitation emails |

The local Compose file deliberately hardcodes local mode. Use a separate environment
configuration for live acceptance. Never paste live credentials into that local demo.
The Workspace screen accepts phone number ID, WABA ID and access token in non-local
mode. The backend verifies the phone, subscribes the WABA, encrypts the token using
AES-GCM and returns only connection metadata. Disconnect erases the token and blocks
future sends/events locally. It does not remove the app from Meta's WABA subscription;
manage that subscription in Meta when decommissioning an account.

GET challenges must match the configured token. POST webhooks verify
`X-Hub-Signature-256` against the exact raw request bytes with a constant-time HMAC
comparison before persisting. Accepted payloads and individual provider message IDs
are deduplicated. Delivery updates are monotonic and can arrive before a send's
provider ID is committed. See Meta's [webhook verification reference](https://whatsapp.github.io/WhatsApp-Nodejs-SDK/api-reference/webhooks/start/).

Free-form replies require a customer message within 24 hours, checked both when
queued and before a provider send. Outside that window, select a currently approved
template from the WABA. This basic adapter supports approved body/footer templates
without parameters, headers or buttons. Approval is refreshed from Meta when the
template is selected for sending. Parameterized templates need a later extension.
Uploads are authenticated and scoped; outbound PNG/JPEG/PDF media is uploaded to Meta
before sending. Inbound media currently appears as a typed placeholder; automatic
download of provider media is not included in the local acceptance journey.

## Live acceptance still required

- Complete Embedded Signup/app review and validate permissions using the customer's account.
- Verify webhook challenge/signature with actual Meta test events and replay them safely.
- Send a test text, each supported media type and an approved simple template to an
  allowlisted recipient; verify delivery callbacks and the service-window boundary.
- Exercise token expiry/revocation, disconnect, rate limits and ambiguous provider timeouts.
- Validate credential rotation and recovery; changing CREDENTIAL_KEY without re-encrypting
  credentials makes existing tokens unreadable.

No real outbound message or account verification was performed in local development.
Meta documentation endpoints returned rate limits during implementation, so the
current app-review/onboarding requirements must be rechecked during live acceptance.
