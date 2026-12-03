# Automation rollout

Owners and admins manage drafts from **Automations**. Start with a blank flow or a built-in starter, make edits, and use **Test saved draft** to preview the path. Choose the test time in your device’s timezone. After-hours checks use the workspace timezone and its default routing team’s working hours in preview. Live execution uses the conversation team’s hours, falling back to the default team.

The editor accepts incomplete drafts. Publishing validates the graph and requires the workspace's current live WhatsApp connection to have received an inbound message and delivered an agent reply in that conversation. Publishing pins every waiting session to its starting version. Pause, manual assignment, team changes, chat closure, and agent replies release bot control and cancel queued bot messages that have yet to start.

## Schema and rollback

Migration 000120 adds workspace automations, immutable versions, waiting sessions, run history, and message metadata. Apply it before starting the updated API and worker. No new environment variables are required.

For rollback, stop the updated API and worker before applying the down migration and starting the previous build. The rollback marks queued and retrying bot messages failed, removes automation data and preserves inbox messages. Back up the database if drafts or run history must be retained. Reconcile already-started sends through the existing delivery recovery workflow.

## Acceptance records

- The local simulator browser test exercised starter creation, block drag and keyboard insertion, saved-answer branching, menu loops, typed fallback, handoff, autosave, and invalid publish validation. Backend integration tests use isolated PostgreSQL databases and controlled provider responses. See [#141](https://github.com/jishnut459/whatsapp-saas/issues/141).
- Actual WhatsApp button or list selection, bot response delivery and inbox handoff require the separate #111 live onboarding acceptance and an authorized test phone.
