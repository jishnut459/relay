# Templates Screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the template cards with names grouped by purpose beside one phone that shows the selected message.

**Architecture:** The backend stores an optional `purpose` in the draft's JSON definition and returns it with library entries. A pure module turns library entries into rows, groups and filters. `WhatsAppTemplateLibrary` keeps loading, deleting and the builder, and hands display to two new components: the names list and the phone. On phones the same phone content opens in the existing bottom sheet.

**Tech Stack:** Go, PostgreSQL JSONB, Next.js, TypeScript, Tailwind, Base UI, node:test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-24-template-experience-design.md`, section 1 and "What has to change underneath". Look: `docs/superpowers/specs/template-experience-mockups/template-final.html` and option A in `template-mobile.html`.

**Issue:** #170, part 1. Use `Refs #170`. Branch from the latest `origin/main`.

## Global Constraints

- No database migration and no new dependency.
- Only owners and administrators see this screen. Everything stays inside its workspace.
- The phone is a preview only: no Send, Duplicate or Delete beside it on tablets and wider.
- A label appears on a name only when a template is not approved.
- Never cut a name so that two templates look the same. Names wrap.
- Works with a keyboard and a screen reader. No sideways scrolling at 320, 390, 768, 820, 1024, 1280 and 1440 px.
- Older drafts and templates with numbered variables still open, copy and submit.
- The current builder form and `TemplateStart` stay until part 3.

## Decisions the spec leaves open

- **Languages:** templates with the same name share one row. A second entry with the same name and language gets its own row. Unnamed drafts never share a row.
- **Row status:** the entry that most needs attention: rejected, then draft, then in review, then any other status, then approved. With several languages the label adds the language, for example "Rejected · Hindi".
- **Status filters:** All, Approved, Rejected, In review, Drafts. A row is counted wherever any of its languages match. In review is `PENDING`, `IN_APPEAL` and `SUBMISSION_UNCONFIRMED`. Other statuses, such as `PAUSED`, appear under All with their own label.
- **Menu:** with several languages, "⋯" lists each action once per language, because Delete removes one language only. That includes Edit, Fix or Check and retry for every language the visible button does not serve.
- **Check and retry** stays: it takes the place of Fix or Edit on an unconfirmed submission.
- **The type filter goes.** The category stays visible beside the phone, because Meta can change it and it affects cost.
- **Purpose in the current form:** starters set it. The form gets an optional Purpose field so a blank template can have one too.
- **See it as** starts as "Priya". It is hidden when the message has no customer name, and an empty box shows the saved example.

## Files

| File | Responsibility |
|---|---|
| `backend/internal/support/template_management.go` | Store, check and return `purpose` |
| `frontend/lib/whatsapp-template-rows.ts` (new) | Rows, groups, filters, names and wording. No React |
| `frontend/components/whatsapp-template-names.tsx` (new) | Status filters, grouped names, "⋯" menu |
| `frontend/components/whatsapp-template-stage.tsx` (new) | Phone with name, status, See it as and language |
| `frontend/components/whatsapp-template-library.tsx` | Loading, search, selection, actions, dialogs |
| `frontend/components/whatsapp-template-bubble.tsx` | `TemplatePhone` fills the height it is given |
| `frontend/components/whatsapp-template-builder.tsx` | Purpose field, reason for a Fix |

## Review Focus

1. A name whose languages have different statuses: Fix and Delete must act on the language they name. (Task 4)
2. A search or filter that hides the selected template: the phone shows the first match, never a hidden template. (Task 4)
3. A refresh, or a draft becoming a submitted template, keeps the same template selected. (Task 4)
4. A very long name or message at 320 px: no sideways scrolling, and every action stays reachable. (Task 5)
5. A sheet open on a phone that is then turned or widened: it closes, the template stays selected, and Back still works. (Task 5)

---

### Task 1: Store and return the purpose

**Files:**
- Modify: `backend/internal/support/template_management.go` (`templateDraft`, `normalize`, `templateLibraryEntry`, `templateLibrary`)
- Modify: `scripts/openapi.mjs`, `docs/openapi.yaml` (generated)
- Test: `backend/internal/support/template_purpose_test.go` (new)

**Interfaces:**
- Produces: JSON field `purpose`, omitted when empty, in the draft definition and in library entries. Values: `orders`, `appointments`, `payments`, `offers`, `festivals`, `feedback`.
- `Purpose` goes on `templateDraft` and `templateLibraryEntry`, **not** on `Template`: `Template` feeds the inbox and its version. Part 2 adds it to the inbox list.

- [ ] **Step 1: Write the failing tests.** Set up the server as in `TestTemplateLibrarySubmissionRecoveryAndIsolation`.

  `TestTemplatePurpose`:
  - POST a complete draft with `"purpose":"orders"`: 201, and the library entry has `Purpose == "orders"`.
  - Connect with mode `fake` and submit it: the entry is `APPROVED` and still has `Purpose == "orders"`.
  - `simulated-hello-world` has `Purpose == ""`.
  - POST with `"purpose":"birthdays"`: 400.
  - PUT an editable draft with no purpose: the entry's purpose becomes `""`.
  - A second workspace's library contains no entry with purpose `orders`.

  `TestTemplatePurposeDoesNotAffectMeta`: two drafts that differ only in purpose have equal `components()`, and `matches` still returns true against the simulated catalog entry.

- [ ] **Step 2:** From `backend/`, run `go test ./internal/support -run TestTemplatePurpose -v`. Expected: FAIL, unknown field `Purpose`. The database tests need the same test database as the existing ones; a skipped test does not count as a pass.
- [ ] **Step 3: Implement.** Add `Purpose string` with tag `json:"purpose,omitempty"` to both structs. In `normalize`, trim and lowercase it, and return false for an unknown value. Make this the **last** check, because `scan` ignores the result and relies on the defaults set before it. In `templateLibrary`, set it on the local entry and again after `item = match.libraryEntry(a)` replaces that entry.
- [ ] **Step 4:** Run the tests again. Expected: PASS.
- [ ] **Step 5:** Add `purpose` as that enum to `draftProperties` and `TemplateLibraryEntry` in `scripts/openapi.mjs`, both optional. Run `node scripts/openapi.mjs`. Expected: `docs/openapi.yaml` changes only by the new field.
- [ ] **Step 6:** Run `go test ./...` and `go vet ./...`, then commit `feat: store a purpose with each template`.

### Task 2: Turn library entries into rows

**Files:**
- Create: `frontend/lib/whatsapp-template-rows.ts`
- Modify: `frontend/lib/api.ts` (`Definition` gets `purpose?: Purpose`; move `LibraryEntry` here from the library component and add `purpose?: Purpose`)
- Modify: `frontend/lib/whatsapp-template-starters.ts` (each starter's definition gets the lowercase form of its group as `purpose`)
- Test: `frontend/lib/whatsapp-template-rows.test.mjs`

**Interfaces:**
- Produces, in `lib/api.ts`: `type Purpose = "orders" | "appointments" | "payments" | "offers" | "festivals" | "feedback"`
- Produces, in `lib/whatsapp-template-rows.ts`:

```ts
export type StatusFilter = "" | "approved" | "rejected" | "review" | "draft";
export type Row = { key: string; name: string; purpose?: Purpose; entries: LibraryEntry[]; lead: LibraryEntry };
export const purposes: Record<Purpose, string>; // "Orders", "Appointments", ... in the order above
export function plainName(name: string): string;
export function entryKey(entry: LibraryEntry): string; // id, or name:language without one
export function statusKind(status: string): Exclude<StatusFilter, ""> | "other";
export function statusText(entry: LibraryEntry): string;
export function templateRows(entries: LibraryEntry[]): Row[];
export function filterRows(rows: Row[], query: string, filter: StatusFilter): Row[];
export function statusCounts(rows: Row[]): Record<StatusFilter, number>;
export function groupRows(rows: Row[]): { label: string; rows: Row[] }[];
export function shownEntry(rows: Row[], selected: string, filter: StatusFilter): LibraryEntry | undefined;
export function primaryAction(entry: LibraryEntry): "fix" | "edit" | "retry" | undefined;
export function rejectionText(reason: string): string;
export function hasCustomerName(entry: LibraryEntry): boolean;
export function valuesFor(entry: LibraryEntry, customer: string): { values: Record<string, string>; headerValue: string };
```

- [ ] **Step 1: Write the failing tests.** Use a small `entry(overrides)` helper. Assertions:
  - `plainName("order_shipped")` is `"Order shipped"`; `plainName("")` is `"Untitled draft"`.
  - `order_update` in `en_US` and `en_GB` gives one row with two entries. Two `en_US` entries with that name give two rows with different keys. Two unnamed drafts give two rows.
  - A row's purpose is the first one found among its entries.
  - An approved `en_US` with a rejected `hi`: `lead` is the `hi` entry. The row is counted once under both `approved` and `rejected`, and once under `""`.
  - `statusKind`: `PENDING`, `IN_APPEAL` and `SUBMISSION_UNCONFIRMED` are `review`; `PAUSED` is `other`.
  - `groupRows` keeps the purpose order, puts rows without a purpose last under `"Other"`, and omits empty groups.
  - `filterRows` finds `order_shipped` by "order shipped", by `order_shipped` and by words in any language's body.
  - `shownEntry`: returns the selected entry while its row is visible, even when the filter found another language; otherwise the first visible row's entry that matches the filter, preferring its `lead`; `undefined` with no rows.
  - `primaryAction`: `retry` when `can_retry`; `fix` for `REJECTED` that is supported and named; `edit` when `editable` with a `draft_id`; otherwise `undefined`, including a rejected but unsupported entry.
  - `rejectionText("INVALID_FORMAT")` is `"Invalid format"`; `"Simulated rejection for review practice."` is unchanged.
  - `valuesFor` with "Priya Rao" sets `customer_name` to "Priya Rao" and `first_name` to "Priya", leaves `order_number` and a numbered `1` at their examples, and keeps every example when the customer is blank. It fills the header value the same way.
  - `hasCustomerName` is false for a body whose only variable is `{{1}}`.
  - Every starter has a purpose that exists in `purposes`.
- [ ] **Step 2:** From `frontend/`, run `node --test lib/whatsapp-template-rows.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Reuse `templateMatches`, `contactNameFor`, `templateFields` and `languageLabel`. `statusText` reads: approved "Approved. Your team can send it from any chat."; rejected "Meta rejected this. " plus `rejectionText`; review "Meta is reviewing this."; draft "Draft. Not sent to Meta yet."; anything else, the status in plain words. An `unsupported` or `notice` text replaces the approved, review and draft wording.
- [ ] **Step 4:** Run `npm test` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: group templates by purpose and language`.

### Task 3: Purpose and the reason for a Fix in the builder

**Files:**
- Modify: `frontend/components/whatsapp-template-builder.tsx`
- Modify: `frontend/components/whatsapp-template-library.tsx` (`entryDefinition` copies `purpose`)
- Test: `frontend/e2e/whatsapp-templates.spec.ts`

**Interfaces:**
- Produces: `TemplateBuilder` gets an optional prop `reason?: string`.

- [ ] **Step 1:** In the first browser journey, assert that "Weekend offer" opens the form with Purpose "Offers", that "Start from blank" shows "Other", and that a saved Purpose is still there when the draft is reopened. Run `npm run test:e2e -- e2e/whatsapp-templates.spec.ts`. Expected: FAIL, no Purpose field.
- [ ] **Step 2: Implement.** Add a Select labelled **Purpose** beside Category, with "Other" for none, then the six purposes. With `reason`, show at the top of the form: "Meta rejected the original: {reason} Change the wording, then send this copy."
- [ ] **Step 3:** Run the journey again. Expected: PASS. Commit `feat: choose a purpose in the template form`.

### Task 4: Names beside one phone

**Files:**
- Create: `frontend/components/whatsapp-template-names.tsx`, `frontend/components/whatsapp-template-stage.tsx`
- Modify: `frontend/components/whatsapp-template-library.tsx`, `frontend/components/whatsapp-template-bubble.tsx`, `frontend/app/globals.css`
- Test: `frontend/e2e/whatsapp-templates.spec.ts`

**Interfaces:**
- Consumes: everything Task 2 produces, and `reason` from Task 3.
- Produces:

```ts
export type TemplateAction = "fix" | "edit" | "retry" | "duplicate" | "delete";
export function TemplateNames(props: {
  rows: Row[]; counts: Record<StatusFilter, number>; filter: StatusFilter; onFilter: (filter: StatusFilter) => void;
  shown?: string; onSelect: (row: Row) => void; onAction: (action: TemplateAction, entry: LibraryEntry) => void; busy: boolean;
}): JSX.Element;
export function TemplateStage(props: {
  base: string; row: Row; entry: LibraryEntry; customer: string;
  onCustomer: (name: string) => void; onLanguage: (entry: LibraryEntry) => void;
}): JSX.Element;
```

- [ ] **Step 1: Rewrite the browser tests that use cards.** Replace "template cards show the whole message and open in full" with "template names sit beside one phone", and update the other journeys to find a template by its name button and the message inside `getByRole("complementary", { name: "Customer's phone" })`. Assert:
  - Names are in the "Template library" list under purpose headings; built-in templates are under "Other".
  - Choosing a name sets `aria-pressed="true"` and the phone shows that message.
  - Typing "Asha" in **See it as** changes the message. The box is absent for a template with only numbered variables.
  - `order_update` is one name, and its language switch changes the message from "Hi" to "Hello".
  - With `/template-library` mocked to an approved `en_US` and a rejected `hi` of one name: the label is "Rejected · Hindi", Fix opens the Hindi wording, and "Delete Hindi" sends `DELETE` with the Hindi entry's ID.
  - The status buttons show counts, and choosing Rejected leaves only rejected names.
  - Search that hides the selected template shows the first match on the phone. No match shows "No templates match. Clear the search or choose All." and no phone.
  - Selecting a template and pressing Refresh keeps it selected, including a draft that has since been submitted.
  - Fix on a rejected template opens the form with Meta's reason and a `_v2` name, and the rejected one stays listed.
  - The phone area has no Duplicate, Delete or Send button.
  - An unsupported template shows its reason and has no Duplicate. A 503 still shows the error, New template and the Quick replies tab.
- [ ] **Step 2:** Run the spec. Expected: FAIL on the new assertions.
- [ ] **Step 3: Implement the names.** Status filters are buttons with `aria-pressed`, a count and the mock-up's colours. Each row has the name button, its label, one visible button from `primaryAction(lead)` (Fix, Edit or Check and retry) and a "⋯" `DropdownMenu` named "More for {name}". The menu has Duplicate, when the entry is supported and named, and Delete, when `deletable`. Leave the menu out when it would be empty.
- [ ] **Step 4: Implement the phone.** An `aside` labelled "Customer's phone" with the plain name, `statusText`, the category, `TemplatePhone`, then See it as and the language buttons. It sticks below the header, and the message scrolls inside it. The scrolling area takes keyboard focus. Selecting a template does not move focus.
- [ ] **Step 5: Implement the layout.** Phone column 350 px from 1440 px, 310 px from 1001 px, 290 px below that. Names in 3, 2 and 1 columns at the same widths. Copy the mock-up's rule that lets small groups share a line.
- [ ] **Step 6: Rewire the library.** Hold `selected` as an entry key and get the visible one from `shownEntry`. Keep search, Refresh, the simulated badge, notices, retry and the delete dialog. After a save or submission, select that template. Remove the card list, detail dialog and type filter. Keep `TemplateCardChat`, which `TemplateStart` uses.
- [ ] **Step 7:** Run the spec, `npm run typecheck`, `npm run lint` and `npm run build`. Expected: PASS. Commit `feat: show template names beside one phone`.

### Task 5: Phones

**Files:**
- Modify: `frontend/components/whatsapp-template-library.tsx`, `frontend/components/whatsapp-template-names.tsx`, `frontend/components/whatsapp-template-stage.tsx`, `frontend/app/globals.css`
- Test: `frontend/e2e/whatsapp-templates.spec.ts`

**Interfaces:**
- Consumes: `useScreen()` and `DialogContent side="bottom"`. The shared `Dialog` already closes on the device's Back on phones, so add no second back layer.

- [ ] **Step 1: Write the failing test** "a template slides up over the list on a phone", at 390 × 844:
  - The list shows names only, with no phone and no "⋯" menu. Search opens from an icon button. New template is an icon button named "New template". The filters stay on one line, without Approved.
  - Tapping a name opens a dialog with that name, the message, See it as, language, Duplicate, Delete, and Fix or Edit.
  - `page.goBack()` closes it, stays on Templates and returns focus to the name.
  - Delete in the sheet closes the sheet and opens the confirmation.
  - With the sheet open, widening to 1024 px closes it and leaves that template on the phone beside the list. Afterwards `history.state?.relayDepth ?? 0` returns to 0.
  - With a 200-character name and a 4,000-character message, there is no sideways scrolling at any width in Global Constraints, and Delete can be scrolled to and pressed at 320 px.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3: Implement.** When `useScreen()` is `phone`, render `TemplateStage` inside a bottom sheet, without the drawn phone frame, and with the actions below it. Closing search clears it, so no hidden filter stays on.
- [ ] **Step 4:** Run `npm run test:e2e`, the whole suite. Expected: PASS. Commit `feat: open templates in a sheet on phones`.

### Task 6: Documents and final checks

**Files:**
- Modify: `docs/whatsapp-templates.md`

- [ ] **Step 1:** Describe the new screen, `purpose`, and that a submitted template without one stays under Other. State the rollback: deploy the previous version; no migration; an older version ignores `purpose` and drops it when a draft is saved again.
- [ ] **Step 2:** Run every check in `AGENTS.md`, including the Compose start and `/healthz`.
- [ ] **Step 3:** Take screenshots at 390, 820, 1180, 1366 and 1920 px, compare them with the mock-ups and show them to the user.
- [ ] **Step 4:** Open a draft PR with `Refs #170`. Leave the issue open.
