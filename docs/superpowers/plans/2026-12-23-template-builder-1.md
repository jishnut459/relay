# Template Builder, Delivery 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A full-page template builder with Utility and Marketing categories, text header, footer and buttons, a starter library, pre-submit checks, and inbox sending of all of it.

**Architecture:** Drafts stay as JSONB, so new definition fields need no migration there. One migration stores header and button values on queued messages. The React dialog editor becomes a page view inside Automations → Templates, split into start screen, builder and preview.

**Tech Stack:** Go, PostgreSQL 17, River, Next.js/TypeScript, shadcn/ui, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-23-template-builder-design.md`

Deliveries 2 (media headers) and 3 (duplicate and delete) get their own plans.

## Global Constraints

- Official Meta Cloud API only; the local simulator covers every new behaviour.
- Name: `^[a-z0-9_]{1,512}$`. Header text ≤ 60 characters, at most one variable. Body ≤ 1024 characters, ≤ 20 variables. Footer ≤ 60 characters, no variables.
- Buttons ≤ 10 total; quick reply ≤ 10, website ≤ 2, phone ≤ 1, copy code ≤ 1. Label ≤ 40 characters. URL ≤ 2000 characters, `https`, at most one variable, at the end. Copy code sample ≤ 20 characters.
- Categories: `UTILITY`, `MARKETING`. Copy code only for `MARKETING`.
- Named variables for new templates; positional ones still send.
- New templates use `{{name}}` in header and body and `{{1}}` in a website URL.
- Approved templates, saved drafts and queued messages from before this change keep working.
- All data stays workspace scoped.
- No new dependencies.

## Review Focus

1. A queued message or approved template from before the change: same version hash, same rendered body, still sends (Task 2, Task 3).
2. A WhatsApp Manager template with an unsupported part (media header, FLOW button): listed as not sendable, no panic (Task 2).
3. Duplicating a rejected template: category, header and buttons survive (Task 6).
4. A URL value with spaces, `?` or `#`: percent-encoded in the send payload (Task 3).
5. Leaving the builder with unsaved changes: the owner is asked first (Task 6).

## Running backend tests

`TEST_DATABASE_URL` must point at a disposable PostgreSQL database (see `.github/workflows/verify.yml`). Without it, database tests skip; a skip is not a pass.

---

### Task 1: Draft definition, validation and submission

**Files:**
- Modify: `backend/internal/support/template_management.go`, `backend/internal/support/templates.go` (component types)
- Create: `backend/internal/support/template_buttons_test.go`

**Interfaces:**
- Produces, in `templates.go`:

```go
type templateButton struct {
	Type    string `json:"type"` // QUICK_REPLY, URL, PHONE_NUMBER, COPY_CODE
	Text    string `json:"text,omitempty"`
	URL     string `json:"url,omitempty"`
	Phone   string `json:"phone_number,omitempty"`
	Example string `json:"example,omitempty"` // URL variable or coupon sample
}
```

- `templateDraft` gains `Category string json:"category"`, `Header string json:"header"`, `Buttons []templateButton json:"buttons"`. A header variable's sample is `Examples["header:"+name]`.
- `templateComponent` gains `Format string json:"format,omitempty"`, `Buttons []metaButton json:"buttons,omitempty"`; `Text` becomes `omitempty`. `templateComponentExample` gains `header_text_named_params` and `header_text`.
- `metaButton{Type, Text, URL, PhoneNumber, Example json.RawMessage}`: Meta sends `example` as an array for URL and a string or array for COPY_CODE.

- [ ] **Step 1: Write the failing test** `TestTemplateDraftValidation`, a table over `templateDraft.validate()`. Base draft: name `order_update`, `en_US`, body `Hello {{customer_name}}, ready.`, example `Sam`. Rows expecting `""`: base; empty category (normalizes to `UTILITY`); Marketing with header `News for {{city}}` + `header:city` sample, footer, and buttons `QR, QR, URL, PHONE_NUMBER, COPY_CODE`. Rows expecting non-empty: category `AUTHENTICATION`; header of 61 runes; two header variables; missing header sample; 11 quick replies; 3 URL; 2 phone; 2 copy code; copy code on Utility; 41-rune label; `http://` URL; `{{1}}` not at URL end; URL variable without `Example`; phone `abc`; order `QR, URL, QR`; copy code sample of 21 runes; duplicate quick reply labels.
- [ ] **Step 2: Add** `TestTemplateDraftComponents`: the Marketing row yields components in order `HEADER, BODY, FOOTER, BUTTONS`; header has `format:"TEXT"` and `header_text_named_params`; URL button has `example:["<sample>"]` with the variable value only; COPY_CODE has `example` and no `text`.
- [ ] **Step 3: Run** `go test ./internal/support -run TemplateDraft -v`. Expected: compile failure.
- [ ] **Step 4: Implement** `normalize()` (default category, upper-case types, size caps: header ≤ 240 bytes, ≤ 10 buttons), `validate()`, `components()`. Phone: `^\+?[0-9]{7,20}$`. Quick replies must be contiguous.
- [ ] **Step 5: Use the category** in `createMetaTemplate` (live payload and fake result), in the local library entry (replace hard-coded `"UTILITY"`), and set header and buttons on that entry. `simulatedTemplateCatalog` returns the draft's category.
- [ ] **Step 6: Run** `go test ./internal/support -run Template -v`. Expected: PASS.
- [ ] **Step 7: Commit** `feat: template drafts support category, header and buttons`.

### Task 2: Read the new parts from Meta's catalog

**Files:**
- Modify: `backend/internal/support/templates.go` (`Template`, `definition`), `template_management.go` (`draftFromMeta`, `matches`)
- Test: `template_buttons_test.go`

**Interfaces:**
- Produces: `Template` gains `Header string json:"header"`, `HeaderParameter string json:"header_parameter"`, `Buttons []templateButton json:"buttons"` (never null).

- [ ] **Step 1: Write the failing test** `TestTemplateDefinition`:
  - text header + body + footer + all four button types → no unsupported reason, fields filled.
  - `HEADER` with `format:"IMAGE"`, header with empty format, button type `FLOW`, two `BUTTONS` components → unsupported reason.
  - URL button `https://e.test/{{1}}` → supported; `https://e.test/{{1}}/x` → unsupported.
  - body-and-footer template: `Version` equals `sha256(json([mode,waba,phone,id,name,language,category,format,body,footer]))`, exactly as today.
  - changing a button label or the header changes `Version`.
  - `draftFromMeta` restores category, header, buttons and samples; `matches` is false when a button differs.
- [ ] **Step 2: Run** `go test ./internal/support -run TemplateDefinition -v`. Expected: FAIL.
- [ ] **Step 3: Implement.** Append header and buttons to the hashed slice only when either is present. Replace the unsupported message with: `This template has a part the inbox cannot send yet.`
- [ ] **Step 4: Run** `go test ./internal/support -v`. Expected: PASS, including existing template tests.
- [ ] **Step 5: Commit** `feat: read text headers and buttons from the template catalog`.

### Task 3: Send header and button values

**Files:**
- Create: `backend/db/migrations/000124_message_template_extra.up.sql`, `.down.sql`
- Modify: `templates.go` (`render`, `payload`, `validateQueuedTemplate`), `inbox.go` (`send`), `meta.go` (`sendWorker.Work`)
- Test: `templates_test.go`; `docs/database-migrations.md`

**Interfaces:**
- Consumes: Task 2 `Template`.
- Produces: request field `template_extra_values map[string]string`, keys `header` and `button.<index>`; column `messages.template_extra JSONB NOT NULL DEFAULT '{}'`.
- `func (t Template) extraFields() []string` — `header` if `HeaderParameter != ""`, then `button.<i>` for each URL with a variable and each COPY_CODE.
- `render(values []string, extra map[string]string) (string, error)`
- `payload(values []string, extra map[string]string) map[string]any`
- `validateQueuedTemplate(..., saved, savedExtra []byte) (Template, []string, map[string]string, error)`

- [ ] **Step 1: Write failing tests.**
  - `render` joins non-empty parts with `\n\n` in order header, body, footer, button lines `[Label]` (one per line; COPY_CODE is `[Copy offer code]`). A body-only template renders byte-identical to today.
  - Missing, unknown or newline-containing extra value → error. Coupon value over 20 runes → error.
  - `payload`: header `{type:"header",parameters:[{type:"text",parameter_name,text}]}` (no `parameter_name` when positional); body as today; URL `{type:"button",sub_type:"url",index:"<i>",parameters:[{type:"text",text:url.PathEscape-style encoding}]}`; value `a b?#` encodes to `a%20b%3F%23`; copy code `{type:"button",sub_type:"copy_code",index:"<i>",parameters:[{type:"coupon_code",coupon_code}]}`.
  - HTTP: send with extra values stores them and the worker posts that payload; a changed button before dispatch fails the message with `templateChanged`; a row inserted with the old column set still sends; another workspace gets 404 on the conversation.
- [ ] **Step 2: Run** `go test ./internal/support -run Template -v`. Expected: FAIL.
- [ ] **Step 3: Implement.** `send` rejects extra values without a template. Down migration: mark `queued`/`retrying` messages with non-empty `template_extra` as `failed`, then drop the column, following `000117`'s down file.
- [ ] **Step 4: Run** `go test ./...` and `go vet ./...` from `backend/`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: send template header and button values`.

The copy-code send shape is not on the Meta pages read; record it in `docs/whatsapp-templates.md` as unverified until live acceptance.

### Task 4: Show quick-reply taps

**Files:**
- Modify: `backend/internal/support/meta.go` (webhook message struct and body choice)
- Test: `backend/internal/support/templates_test.go`

- [ ] **Step 1: Write failing test** `TestInboundTemplateButtonReply`: a signed webhook with `"type":"button","button":{"text":"Track order","payload":"x"}` stores body `Track order`. An empty text stores `[button message]`.
- [ ] **Step 2: Run** it. Expected: FAIL with `[button message]`.
- [ ] **Step 3: Implement** `Button struct{ Text string } json:"button"`, used when `m.Type == "button"`.
- [ ] **Step 4: Run** `go test ./internal/support -run Inbound -v`. Expected: PASS.
- [ ] **Step 5: Commit** `fix: show the text of template button replies`.

### Task 5: Frontend rules and starters

**Files:**
- Modify: `frontend/lib/api.ts` (`Template`), `frontend/lib/whatsapp-templates.ts`, `.test.mjs`
- Create: `frontend/lib/whatsapp-template-checks.ts`, `whatsapp-template-starters.ts`, `whatsapp-template-checks.test.mjs`

**Interfaces:**

```ts
export type TemplateButton = { type: "QUICK_REPLY" | "URL" | "PHONE_NUMBER" | "COPY_CODE"; text?: string; url?: string; phone_number?: string; example?: string };
export type Definition = { name: string; language: string; category: "UTILITY" | "MARKETING"; header: string; body: string; footer: string; buttons: TemplateButton[]; parameter_format: "NAMED" | "POSITIONAL"; examples: Record<string, string> };
export function templateChecks(d: Definition): { level: "error" | "warning"; message: string }[];
export function orderButtons(buttons: TemplateButton[]): TemplateButton[]; // quick replies first, otherwise stable
export function desktopHidden(buttons: TemplateButton[]): boolean; // 4+, or quick reply mixed with others
export type Starter = { label: string; group: "Orders" | "Appointments" | "Payments" | "Offers" | "Festivals" | "Feedback"; definition: Partial<Definition> };
export const starters: Starter[];
```

- [ ] **Step 1: Write failing tests:** one error per blocking rule in Global Constraints plus empty name, empty body, body starting or ending with a variable, missing sample; a warning for each of `offer`, `sale`, `discount`, `% off` in Utility and none in Marketing; `orderButtons` and `desktopHidden` cases; every starter returns no errors, has 2 or more per group, and Offers and Festivals are `MARKETING`.
- [ ] **Step 2: Run** `npm test` in `frontend/`. Expected: FAIL.
- [ ] **Step 3: Implement.** Write our own starter copy.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: template checks and starter library`.

### Task 6: Builder page, starting screen and preview

**Files:**
- Create: `frontend/components/whatsapp-template-builder.tsx`, `whatsapp-template-start.tsx`, `whatsapp-template-preview.tsx`, `whatsapp-template-buttons.tsx`
- Modify: `whatsapp-template-library.tsx` (list only), `whatsapp-template-picker.tsx` (import the moved preview)
- Test: `frontend/e2e/whatsapp-templates.spec.ts`

**Interfaces:**
- Consumes: Task 5.
- `WhatsAppTemplatePreview({ header, body, footer, buttons, values })`
- `TemplateStart({ onChoose(definition: Partial<Definition>), onCancel })`
- `TemplateBuilder({ base, initial, connected, simulated, onClose, onSaved })` — same props as today's `TemplateEditor`.

- [ ] **Step 1: Update the browser journey** to the page view: the builder is the region `Create WhatsApp template` (not a dialog); starting screen offers `Start blank` and starter cards. Add: choose an Offers starter, add a website button and a quick reply, see both in the preview, a missing sample disables Submit with its message listed, `Back` after an edit asks to discard; a duplicated rejected template keeps category, header and buttons.
- [ ] **Step 2: Run** `npm run test:e2e -- e2e/whatsapp-templates.spec.ts` against `docker compose up --build -d`. Expected: FAIL.
- [ ] **Step 3: Build** layout A: form cards (basics, header, message, footer, buttons, checks) left, sticky preview right from `lg`, preview below on narrow screens. Message toolbar: bold `*`, italic `_`, strikethrough `~`, the existing `emoji-picker`, Add variable. Submit disabled on any error; Save draft always enabled. Use `orderButtons` before saving. Unsaved-change prompt uses the existing `Dialog`, and `beforeunload` for reload. No header media options yet.
- [ ] **Step 4: Run** `npm run typecheck && npm run lint && npm run build`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: full-page template builder`.

### Task 7: Send from the inbox

**Files:**
- Modify: `whatsapp-template-picker.tsx`, `inbox.tsx:1020-1060`, `frontend/app/preview/inbox/fixtures.ts` if it builds a `Template`
- Test: `frontend/e2e/whatsapp-templates.spec.ts`

**Interfaces:**
- `onSend(template, values, key, extra: Record<string, string>)`; the inbox posts `template_extra_values`.

- [ ] **Step 1: Extend the journey:** the agent picks a template with a header variable and a website variable, Send stays disabled until both are filled, the preview and sent bubble show header, body, footer and `[Label]` lines, and a simulated quick-reply webhook shows its text.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement** inputs labelled `Header: <variable>`, `<button label> link ending`, `Coupon code`; keep values per template version as today. Include header and buttons in `rendered`.
- [ ] **Step 4: Run** the journey, `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: fill header and button values when sending templates`.

### Task 8: Contract, docs and full verification

**Files:**
- Modify: `scripts/openapi.mjs`, `docs/openapi.yaml` (generated), `docs/whatsapp-templates.md`

- [ ] **Step 1: Add** the new fields to `templateProperties`, `draftProperties` and `MessageInput`; regenerate with `node scripts/openapi.mjs`.
- [ ] **Step 2: Update** the doc: categories, header, buttons, `template_extra_values`, migration `000124` and rollback, live checks still pending (copy code, URL button send).
- [ ] **Step 3: Run** `go test ./...`, `go vet ./...`, `gofmt -l .` (no output); `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`; `docker compose config --quiet`, `docker compose up --build -d`, `curl --fail http://127.0.0.1:8080/healthz`; `npm run test:e2e`. Expected: all pass.
- [ ] **Step 4: Commit** `docs: template builder contract and notes`.
