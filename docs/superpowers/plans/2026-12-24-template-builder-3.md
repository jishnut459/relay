# Template builder part 3: duplicate and delete

**Spec:** `docs/superpowers/specs/2026-12-23-template-builder-design.md`

## Rules

- `DELETE /api/v1/workspaces/{workspace}/template-library/{entry}`, owner or admin. `entry` is the library entry ID: a draft ID or Meta's template ID. 204 on success, including already gone.
- Meta call: `DELETE /{waba}/message_templates?hsm_id=…&name=…`. Never without `hsm_id`: a name alone deletes every language.
- Never-submitted drafts are deleted locally with no Meta call.
- A submitted template missing from a complete catalog is deleted locally.
- A catalog or Meta failure keeps the template listed.
- Unconfirmed submissions: delete the match if found; otherwise wait out the retry delay.
- `DISABLED`, `PENDING_DELETION` and `DELETED` templates, and built-in practice templates, are not deletable (`deletable` in the library entry).
- Duplicate is frontend only: every supported entry opens the builder as a new draft with a `_v2` name. No new file is chosen for the user.

## Tasks

1. API and tests: `backend/internal/support/template_delete.go`, `template_delete_test.go`, route, `deletable`.
2. UI and browser test: Duplicate and Delete on cards and the detail dialog, confirmation naming template and language with the 30-day warning.
3. Docs: `docs/whatsapp-templates.md`, `scripts/openapi.mjs`, `docs/openapi.yaml`.

## Review focus

- A delete that removes more than the chosen language.
- A submission racing a delete that orphans a template at Meta.
- Another workspace's entry.
- A retry after a timed-out delete.
- Reconnecting a different account before deleting.
