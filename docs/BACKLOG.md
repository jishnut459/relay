# Product delivery backlog

The next increment is the **simulator-first WhatsApp automation canvas**. Live bot delivery depends on connecting WhatsApp and verifying the first support conversation. The [GitHub issues](https://github.com/jishnut459/whatsapp-saas/issues) below track delivery and acceptance.

## Backlog reset (2026-11-30)

At the user's explicit request, all 74 previously existing issues were deleted and replaced with this focused plan. Removal is a scope reset, not evidence that the previous issues were implemented or accepted. Existing pull requests and application code are unchanged by the issue reset. Historical issue references elsewhere describe the former backlog and are not active work items.

## Delivery order

| Order | Work item | Dependency | Acceptance |
|---|---|---|---|
| 1 | [#141: Build the no-code WhatsApp automation canvas](https://github.com/jishnut459/whatsapp-saas/issues/141) | #111 for live publishing and delivery | Draft editing, starters, reusable blocks and simulator acceptance, followed by real interactive replies and inbox handoff |
| 2 | [#109: Build resumable WhatsApp setup and first-conversation walkthrough](https://github.com/jishnut459/whatsapp-saas/issues/109) | None | Resumable business setup, connection-path guidance and a complete, clearly simulated first-conversation walkthrough; optional team invitation and assignment |
| 3 | [#114: Automatically route inbound WhatsApp chats](https://github.com/jishnut459/whatsapp-saas/issues/114) | #109 | Team routing settings, automatic assignment, no-agent fallback, and timeout handoffs verified in the simulator |
| 4 | [#120: Apply Relay UI guidelines to the audited screens](https://github.com/jishnut459/whatsapp-saas/issues/120) | #109 | Shared focus, spacing and typography, simulator-first onboarding and regression checks for inbox, settings and reports |
| 5 | [#110: Implement Meta Embedded Signup v4 for a new dedicated WhatsApp number](https://github.com/jishnut459/whatsapp-saas/issues/110) | #109 and #120 | Server-completed dedicated-number connection through official Meta signup, with safe recovery and account/role isolation |
| 6 | [#111: Verify real WhatsApp onboarding and the first support conversation](https://github.com/jishnut459/whatsapp-saas/issues/111) | #109 and #110 | Recorded real-account functional acceptance from signup through inbound message, agent reply and actual delivery confirmation |
| 7 | [#123: Create, review, and send WhatsApp message templates](https://github.com/jishnut459/whatsapp-saas/issues/123) | #111 | Saved Utility drafts and review tracking, approved template sending outside the service window, and separate simulator and live evidence |

Follow this order and keep each issue open until its own acceptance criteria and relevant manual checks have been verified. A merged implementation or a simulated run is not evidence of live Meta acceptance.

Full report attribution for automatic routing is tracked separately after #114 in [#117](https://github.com/jishnut459/whatsapp-saas/issues/117). The [agent performance report (#115)](https://github.com/jishnut459/whatsapp-saas/issues/115) is merged for the existing inbox assignment paths.

## Intended customer journey

1. Register and create a workspace.
2. Save business details and timezone; resume later without losing saved progress.
3. Identify whether the business has a new dedicated number, an existing WhatsApp Business app number or a number with another API provider.
4. Use the supported new dedicated-number path to connect through official Meta Embedded Signup v4. Existing-number paths explain their current availability without destructive account-deletion or migration instructions.
5. Complete any required customer action in WhatsApp Manager, including direct Meta payment setup where applicable.
6. Send a message to the business from a separate WhatsApp phone; see it in the correct shared inbox.
7. Reply and confirm delivery. Track **Account connected**, **First message received** and **First reply delivered** independently using server evidence.
8. Optionally invite an agent and assign or hand off the conversation using the existing team-management features.

Popup completion, a queued message and provider acceptance are not delivery confirmation. Interrupted signup and failed/uncertain sends must have clear recovery paths.

## Existing implementation to reuse

The local support MVP already provides authentication, workspaces, business settings, invitations, team access, a shared inbox, assignment, quick replies, supported media, templates and durable message processing. This plan extends those capabilities rather than rebuilding them.

See [local startup and the simulated journey](local-mvp.md), [Meta credential setup and outstanding live acceptance](meta-setup.md), and the [isolated HTTPS infrastructure](live-infrastructure.md). The current credential-based live connection does not constitute hosted Embedded Signup. Actual account eligibility and messaging still require functional acceptance.

Local development remains credential-free and uses only the simulator. Simulation progress must be labeled and must never certify a live connection or real delivery.

## Product boundaries

- Official Meta WhatsApp Cloud API only; never automate WhatsApp Web.
- Customers own their Meta business assets and pay Meta messaging costs directly. SaaS subscription charges are separate.
- Tenant, role and team access rules apply to setup, connections, messages and attachments.
- Keep credentials encrypted and never commit tokens or customer data.
- Use Embedded Signup v4 and verify current Meta requirements before implementation; operator/app approval and configuration prerequisites must be explicit.
- Coexistence, old-chat import, provider migration, multiple numbers, campaigns, workspace-authored automation templates, external API actions, scheduled delays, subflows, SaaS billing implementation, production hosting and load testing are outside this delivery. Do not recreate the removed broad backlog as part of this work.

## Research behind the approach

Competitor documentation informed connection-path selection, prerequisite guidance and a guided main path with an advanced manual option. It is not evidence that our integration works.

- [WATI: connection options and Embedded Signup](https://support.wati.io/en/articles/11463151-how-to-connect-your-whatsapp-number-to-wati-via-embedded-signup-cloud-api)
- [respond.io: eligibility and connection guidance](https://respond.io/help/whatsapp/whatsapp-api-quick-start)
- [Chatwoot: guided and manual connection methods](https://www.chatwoot.com/hc/user-guide/articles/1677832735-how-to-setup-a-whats_app-channel)
- [Meta: Embedded Signup v4](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/version-4)
- [Meta: server completion, messaging checks and customer payment setup](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-customers-as-a-tech-provider)

## Working agreement

Use focused feature branches and PR bodies with `Refs #<issue-number>`, not automatic closing keywords. Add success, failure and tenant-isolation coverage for new behavior, run the required backend/frontend checks, and perform Compose verification when applicable. Keep PRs draft while verification is incomplete. Document schema, rollback and environment changes. Record manual functional evidence before completing an issue; missing credentials or external approvals remain explicit blockers.
