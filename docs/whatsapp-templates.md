# WhatsApp message templates

[Issue #123](https://github.com/jishnut459/whatsapp-saas/issues/123) tracks this follow-on to [live onboarding acceptance #111](https://github.com/jishnut459/whatsapp-saas/issues/111).

Owners and administrators build templates in **Automations → Templates**, as described under [Making a template](#making-a-template). A template is Utility or Marketing, with a text body, optional text header (one variable), footer and up to 10 buttons: quick reply, website, call and copy code (Marketing only). Incomplete drafts can be saved; submission needs fictional examples for every variable. The library shows Meta’s assigned category, review status and available rejection reason. Existing approved templates from WhatsApp Manager are available in the inbox when their parts are among these, including the previously supported positional definitions. A header can instead be a location, or an image (PNG or JPEG), document (PDF, both up to 5 MiB) or video (MP4, up to 16 MiB). The builder uploads a sample, which Relay sends to Meta through the Resumable Upload API (needs `META_APP_ID`; without it these header types are disabled for live connections). Each send attaches a file as `media_id`, either a new upload or the sample. Video cannot be sent as a normal reply. The library explains which other formats the inbox cannot send.

## Templates screen

Names are grouped by purpose, with one phone beside them that shows the chosen message. On phones the message slides up over the list, and the device's Back closes it. Templates with the same name share one entry, with a language switch. When languages differ in status, the label names the one that needs attention, such as "Rejected · Hindi", and the "⋯" menu lists each action per language.

- **See it as** changes the customer's name in the preview only. Nothing is saved or sent.
- **Fix** opens a copy of a rejected template and shows Meta's reason. The rejected one stays listed.
- **Status filters** count names. A template Meta paused or disabled appears under All.

`purpose` is an optional part of a draft: `orders`, `appointments`, `payments`, `offers`, `festivals` or `feedback`. Ready-made messages set it, and it can be changed under **Group**. Relay never sends it to Meta. Templates without one appear under **Other**: those made in WhatsApp Manager, and those submitted before this field existed, because a submitted template cannot be edited.

## Making a template

**Create template** shows ready-made templates by name, grouped by purpose, with the chosen one on a phone. **Use this template** opens it in the editor. On a phone, pressing a name opens it at once. **Start from blank** opens an empty one.

The editor follows WhatsApp Manager: fields on one side, and a phone that shows the result. The phone is a preview only.

- **Variables** are written as `{{1}}` or `{{customer_name}}`. A template uses numbers or names, never both, which is Meta's rule. **Add variable** inserts the next number, or a name where names are in use. Selected words become its sample. When a field is left, its numbers close up to 1, 2, 3 and the samples move along.
- **Samples** are required for every variable before a template is submitted. Meta states no limit on variables, and neither does Relay.
- **Media sample** adds an image, video, document or location instead of a text header.
- **Submit for review** shows every problem at once, each under its field, with a count that leads to the first. Nothing is reported while someone types. **Save draft** always works.

The rules live in `frontend/lib/whatsapp-template-checks.ts` and `frontend/lib/template-editing.ts`. The server applies the same rules.

### Location header

The template only tells Meta that there is a map. Each send names the place: a name, an address and a position such as `9.9312, 76.2673`. An optional **Usual place**, saved as `usual_place` in the draft, starts filled in for the team and can be changed for each customer. It is not sent to Meta with the template.

## Using a template in a chat

Press **Message templates**, or type `/` in an empty reply box, and choose a name. The message takes the place of the reply box, with a gap for each value. The customer's name fills itself in. A numbered gap shows its sample, such as “e.g. Priya”. Tab or Enter moves to the next gap, and **Send template** stays off until every gap is filled, including a header file, link ending or coupon code. Enter never sends from a gap.

- Closing the template brings back any typed reply. What was typed into the gaps stays with that chat until the page is reloaded, and is never shown in another chat.
- 24 hours after the customer last wrote, the reply box is replaced by three suggested templates and **See all**. Suggestions are the workspace's most-sent templates, then the first approved ones. Private notes stay available, and an unfinished reply is kept.
- If an answer from Relay is lost, sending the same values again cannot repeat the message. With other values, Relay first checks whether the earlier message arrived.
- If Meta's approval or wording changed meanwhile, nothing is sent and the list opens again.

## API

All routes below are scoped to `/api/v1/workspaces/{workspace}`. The full contract is in [OpenAPI](openapi.yaml).

| Method and path | Behavior |
| --- | --- |
| `GET /template-library` | Owner/admin refresh. Reads the connected WABA catalog through all pages. Includes saved drafts even when the catalog is unavailable. Check `catalog_error` and `connected` before interpreting an empty result. |
| `POST /template-drafts` | Owner/admin creates an incomplete draft and receives its ID and revision. |
| `PUT /template-drafts/{draft}` | Owner/admin replaces an editable draft with its current revision. A stale revision or an active submission returns 409. |
| `POST /template-drafts/{draft}/submit` | Owner/admin validates and submits a saved revision. A 204 means Meta acknowledged the submission or it was reconciled. Read the library for the actual review outcome. |
| `GET /templates` | Workspace members receive approved, sendable definitions and their versions, with `purpose` and `uses`. `uses` counts this workspace's sends in the current connection mode, without failed ones. Examples remain in the management library. |
| `POST /conversations/{conversation}/messages` | Queue the chosen name, language and `template_version`, with `template_named_values` keyed by name or ordered `template_values` for positional fields. Header and button values go in `template_extra_values` (`header`, `button.<index>`, `location.name`, `location.address`, `location.position`). Existing positional callers can omit the version. The server renders the body and checks conversation access and the selected definition. |

The outbox checks the current account, approval and definition before dispatch. A changed or revoked template leaves a failed message in the timeline and prompts the agent to choose a template again. A provider send with an uncertain outcome uses the existing delivery reconciliation workflow.

A submission intent is stored before the external POST. An interrupted attempt is reconciled using the original WABA, name, language and complete definition, including examples. An occupied name and language with a different definition requires review in WhatsApp Manager. When the catalog is successfully read and the name and language are absent after two minutes, the owner can explicitly check again and retry. You can continue editing local drafts during a connection or permission failure.

No new environment variables are required. The connected token needs `whatsapp_business_management` for the catalog and template submission, and `whatsapp_business_messaging` for sends. [Meta Message Templates API](https://developers.facebook.com/documentation/business-messaging/whatsapp/reference/whatsapp-business-account/message-template-api)

## Duplicate and delete

**Duplicate** opens a copy of any supported template as a new, unsaved draft. A template made outside Relay with a media header needs a file again.

**Delete** (`DELETE …/template-library/{entry}`) removes one language only: Meta is called with both `hsm_id` and `name`, because a name alone deletes every language. Meta blocks an approved name for 30 days. A draft that was never submitted is removed locally. If Meta cannot confirm the deletion, the template stays listed and the delete can be retried. Disabled templates and the simulator's built-in templates cannot be deleted. No migration.

## Migration and rollback

Location headers and the usual place need no migration: they are part of the existing `definition` and `template_extra` data. The previous version cannot submit or send them. Before rolling back, let queued location messages finish; it marks any left as failed. Drafts with a location header have to be made again or left alone until the new version returns.

The purpose needs no migration: it is stored in the existing `definition` data. To roll back, deploy the previous version. It ignores a saved purpose, and removes it when a draft is saved again.

Migration `000125_media_video` raises the stored-file limit for MP4 only. Rollback keeps stored videos and restores the 5 MiB limit for new files. The Caddy request limit is 17 MB; recreate the proxy when deploying.

Migration `000124_message_template_extra` stores the header and button values of queued sends. Stop all API processes and workers before rolling it back; the down migration marks queued and retrying sends that carry these values as failed.

Migration `000117_whatsapp_templates` adds workspace-owned draft and submission-attempt tables plus a message version column. Existing queued positional rows retain their array values and are checked against their rendered body at dispatch. New named sends use a JSON object keyed by parameter name.

Before rollback, stop all API processes and workers and back up PostgreSQL. The down migration marks queued and retrying named sends as failed so agents can see what needs a new reply. Leave sending and uncertain messages in the existing reconciliation workflow and verify delivery before sending a replacement. The down migration removes local drafts, attempts, and template version fingerprints. Meta retains templates already submitted to its account. Roll back the migration, deploy the previous application, and restart the API and workers.

## Simulator acceptance

Use [the local simulator](local-mvp.md) and run `npm run test:e2e -- e2e/whatsapp-templates.spec.ts` against its Compose stack. The journey creates and reloads an incomplete draft, duplicates a simulated rejection and approves the corrected draft. A separate agent then previews and sends the approved template after an actual synthetic 25-hour-old inbound event. The next inbound event reopens the free-form composer. The browser journey checks keyboard selection, mobile send, saved contact name, and independent reply drafts. Use `E2E_URL`, `E2E_API_URL`, and `MAILPIT_URL` when the local ports differ from the Compose defaults.

## Live Meta acceptance

Status is pending. Not yet verified against Meta: the copy-code send component (`sub_type: copy_code`, `coupon_code`), a website button variable on a named template, media header samples and sends, location headers, and a named header variable at send time. Use a build from #123 only after the #111 live onboarding evidence and with an authorized Meta business account and test recipient.

1. Save and reload an incomplete Utility draft. Add a complete definition and fictional examples, submit, and record the resulting Meta status and category. Verify an approved result and the rejection reason for a rejected fixture if available.
2. Create a second text template directly in the same WABA’s WhatsApp Manager. Refresh Relay’s library and verify that the external template and its language appear when approved.
3. Open an existing test conversation whose last inbound message is more than 24 hours old. Confirm the free-form send is blocked, choose the approved template, preview the exact text and send it.
4. Verify the message on the separate test phone and a corresponding delivery event in Relay. Record date, build, API version, outcomes and blockers with credentials, recipient IDs and customer content removed.

Record live evidence independently from simulator results and leave #123 open while required acceptance remains pending.
