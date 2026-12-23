# Template Builder, Delivery 2 Implementation Plan (media headers)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Test first, commit per task.

**Goal:** Templates can have an image, video or document header: upload a sample, submit, preview and send.

**Architecture:** Sample and sent files live in the existing `media` table. Submission sends the sample to Meta's Resumable Upload API to get a `header_handle`. A send attaches a `media_id` to the queued message; the worker uploads it to the phone number and fills the header component.

**Spec:** `docs/superpowers/specs/2026-12-23-template-builder-design.md`

## Global Constraints

- Header types: `IMAGE` (PNG, JPEG), `VIDEO` (MP4), `DOCUMENT` (PDF). PNG, JPEG, PDF ≤ 5 MiB; MP4 ≤ 16 MiB.
- A video can only be a template header, never a plain chat attachment.
- No sample file is preselected at send time.
- Without `META_APP_ID` (live mode) media headers are disabled with a reason; the simulator always allows them.
- All files stay workspace scoped. Existing templates and queued messages keep their version and body.

## Review Focus

1. Another workspace's `media_id` as sample or at send: refused.
2. A video id sent as a normal reply: refused, not sent to Meta as an image.
3. Sample upload to Meta fails: draft kept, no template POST.
4. Wrong file type for the header: refused at save and at send.
5. An agent who did not upload the sample can use it, and only through a template draft in their workspace.

### Task 1: Accept MP4 uploads

- Create `backend/db/migrations/000125_media_video.{up,down}.sql`: limit 16777216; down restores 5242880 `NOT VALID`. Register in `integration_test.go`.
- `inbox.go` `upload`: MP4 to 16 MiB, others 5 MiB. `send` refuses a `video/mp4` `media_id` unless it fills a video template header.
- `deploy/Caddyfile`: `max_size 17MB`.

### Task 2: Definition

- `templateDraft` gains `header_format` (`""`/`TEXT`, `IMAGE`, `VIDEO`, `DOCUMENT`) and `header_media_id`. A media header has no header text. Save refuses a `header_media_id` outside the workspace; validate requires one and checks its type.
- `Template` gains `header_format` and `sample_media_id`. `definition` accepts media headers; the version includes the format. `matches` compares the format, not the sample.

### Task 3: Submit

- `func (s *Server) uploadTemplateSample(ctx, token, contentType string, data []byte) (string, error)`: `POST {app}/uploads?file_name&file_length&file_type`, then `POST {upload id}` with `Authorization: OAuth`, `file_offset: 0`.
- Component `{"type":"HEADER","format":F,"example":{"header_handle":[h]}}`. Upload happens before the submission attempt is stored.
- Library reports `media_headers: bool`.

### Task 4: Send

- A media-header template requires `media_id` of the matching type; others still refuse attachments.
- Worker: upload to `{phone}/media`, header parameter `{"type":"image"|"video"|"document", ...:{"id"}}`, document with `filename`.
- `GET /templates` sets `sample_media_id` from this workspace's drafts (same name and language); media referenced by a draft is readable by members.

### Task 5: Builder and picker

- Header type select, file upload, preview of the file; checks require a sample. Picker: attach a file or **Use the sample file**.

### Task 6: Journey, contract, docs, full verification

- Browser journey for an image header end to end; `docs/openapi.yaml`, `docs/whatsapp-templates.md`; all checks from `AGENTS.md`.
