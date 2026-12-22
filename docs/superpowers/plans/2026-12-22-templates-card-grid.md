# Templates Card Grid Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A clear templates page: one "New template" button and a grid of equal-size cards.

**Architecture:** A shared `AutomationHeader` replaces the page-level heading for the two Automations views, and each view passes its own actions into it. The template library keeps its data logic; only its layout changes, plus two small dialogs (starter chooser, full template).

**Tech Stack:** Next.js, TypeScript, Tailwind, existing `components/ui`, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-22-templates-card-grid-design.md`

## Global Constraints

- Frontend only. No backend or API changes, no new dependencies.
- Template editor and submission rules do not change.
- The inbox quick-reply popup does not change.
- Branch `feat/templates-card-grid`. The PR body uses `Refs #<issue-number>` (find it in `docs/BACKLOG.md`), never `Closes`.
- All commands run from `frontend/`. Playwright needs the stack: `docker compose up --build -d` from the repo root.

## Review Focus

1. A 4096-character body, or a long name with no spaces, at 320px: cards stay equal and the page does not scroll sideways. (Task 2)
2. Text clipped or left off the card (footer, rejection, unsupported reason, notice) is complete in the detail dialog. (Task 2)
3. Clicking a card action runs that action only, without also opening the detail dialog. (Task 2)
4. A draft with no name and no body still shows "Untitled draft", keeps the same height and can be opened. (Task 2)
5. The library fails to load: the header and tabs stay usable and the error is shown. (Task 2)

---

### Task 1: Shared header, tabs-only navigation

**Files:**
- Create: `frontend/components/automation-header.tsx`
- Modify: `frontend/components/automations-page.tsx`, `frontend/app/page.tsx:258-294`, `frontend/components/workspace-sidebar.tsx:83-126`, `frontend/app/globals.css:152-165` (remove `.nav-sub` rules), `frontend/components/quick-reply-library.tsx`
- Test: `frontend/e2e/automations.spec.ts`

**Interfaces:**
- Produces: `AutomationHeader({ title: string; actions?: ReactNode; view: AutomationView; onNavigate: (view: AutomationView) => void })`, rendering an `h1.page-title` with actions on the right, then the tabs.
- Produces: `WhatsAppTemplateLibrary({ base: string; header: (actions: ReactNode) => ReactNode })` (Task 2 fills the actions).
- Produces: exported `emptyQuickReply` (the current `empty` constant).

- [ ] **Step 1: Update the first test in `automations.spec.ts`**

Replace the sidebar "Templates" click and the "coming soon" assertion with:

```ts
await expect(nav(page).getByRole("button", { name: "Templates", exact: true })).toHaveCount(0);
await page.getByRole("tab", { name: "Templates" }).click();
await expect(heading(page, "WhatsApp templates")).toBeVisible();
await expect(page.getByText("Automatic sending is coming soon")).toHaveCount(0);
```

- [ ] **Step 2: Run it and see it fail**

Run: `npx playwright test e2e/automations.spec.ts`
Expected: FAIL on the sidebar "Templates" count.

- [ ] **Step 3: Implement**

- `page.tsx`: skip the `page-heading` block when the view is `quick-replies` or `templates`, a workspace exists and the role is not `agent`. Agents keep the current heading.
- `AutomationsPage`: build each view's header with `AutomationHeader`. Remove the "coming soon" line.
- Sidebar: remove the sub-link block and any import it leaves unused.
- Quick replies: the header action is a button labelled `Create` that calls `library.edit({ ...emptyQuickReply })`, hidden while `library.draft` or `library.deleting` is set. Pass `canManage={false}` to `QuickReplyTools` only, so the toolbar keeps sort and search without a second button. Check `.quick-response-tools` still lays out with two controls.
- Templates: call `header(null)` for now.

- [ ] **Step 4: Verify**

Run: `npx playwright test e2e/automations.spec.ts e2e/navigation.spec.ts e2e/quick-replies.spec.ts` then `npm run typecheck && npm run lint`
Expected: PASS

- [ ] **Step 5: Commit** (include the spec and this plan)

```bash
git add frontend docs/superpowers
git commit -m "feat: give Automations pages one header and tab navigation"
```

### Task 2: New template button, equal-size cards, detail dialog

**Files:**
- Modify: `frontend/components/whatsapp-template-library.tsx`
- Test: `frontend/e2e/whatsapp-templates.spec.ts`

**Interfaces:**
- Consumes: the `header` prop from Task 1.

- [ ] **Step 1: Update the existing test and add a layout test**

In the existing test, replace the two starter clicks:

```ts
await page.getByRole("button", { name: "New template" }).click();
await page.getByRole("button", { name: /^Blank/ }).click();
// later
await page.getByRole("button", { name: "New template" }).click();
await page.getByRole("button", { name: /^Appointment reminder/ }).click();
```

Add `test("template cards stay the same size and open in full", ...)`. Sign up and create a fake-connected workspace as the first test does. Create two drafts with `POST ${base}/template-drafts`: one with `name: ""`, `body: ""`; one with `name: "x".repeat(200)`, `body: "long ".repeat(800)`, `footer: "Footer only in dialog"`. Both use `language: "en_US"`, `parameter_format: "NAMED"`, `examples: {}`, `revision: 0`. Then assert, at widths 1280 and 320:

```ts
const cards = page.getByRole("list", { name: "Template library" }).getByRole("listitem");
const heights = await cards.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)));
expect(new Set(heights).size).toBe(1);
expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
```

And:

```ts
await expect(cards.filter({ hasText: "Untitled draft" })).toHaveCount(1);
await cards.filter({ hasText: "xxxx" }).getByRole("button", { name: "Edit draft" }).click();
await expect(page.getByRole("dialog", { name: "Edit WhatsApp template draft" })).toBeVisible();
await page.keyboard.press("Escape");
await expect(page.getByRole("dialog")).toHaveCount(0);
await page.getByRole("button", { name: "x".repeat(200) }).click();
await expect(page.getByRole("dialog")).toContainText("Footer only in dialog");
await page.keyboard.press("Escape");
```

Then route `**/template-library` to return status 503 with `{"detail":"Library unavailable"}`, reload, open the Templates tab, and assert the text `Library unavailable`, the "New template" button and both tabs are visible.

- [ ] **Step 2: Run and see it fail**

Run: `npx playwright test e2e/whatsapp-templates.spec.ts`
Expected: FAIL, no "New template" button.

- [ ] **Step 3: Implement**

- Header actions: an icon-only outline button with `aria-label` and `title` of "Refresh from Meta" ("Refresh simulated catalog" when simulated), disabled while loading; then a primary "New template" button.
- "New template" opens a dialog titled "New template" with three full-width buttons: `Blank`, `Order update`, `Appointment reminder`, each with a one-line preview (truncated body; Blank: "Write your own message"). Rename the `Start from scratch` key to `Blank`; its definition stays `{ name: "utility_update" }`. Choosing one closes the chooser and calls `setDraft(startDraft(definition))`.
- Keep the simulated badge and the toolbar. Widen the section from `max-w-6xl` only if three columns do not fit.
- List: `grid gap-3 sm:grid-cols-2 xl:grid-cols-3`, keeping `aria-label="Template library"`.
- Card: fixed height (about `h-64`), `min-w-0 overflow-hidden`, flex column. In order: name (`truncate`), status and category badges, language, body (`line-clamp-3 break-words`), one note line (`line-clamp-1`; rejection when `REJECTED`, else unsupported, else notice), actions with `mt-auto`.
- The name is a button whose `after:absolute after:inset-0` area covers the card (card is `relative`). Action buttons sit above it with `relative z-10`.
- Detail dialog: store `viewing` as the entry id and derive the entry from `entries`. Title is the name. Show badges, language, full body, footer, rejection, unsupported, notice and the same actions. Render the actions from one function shared with the card. An action closes this dialog first.

- [ ] **Step 4: Verify everything**

Run: `npx playwright test` then `npm run typecheck && npm run lint && npm run build`
Expected: PASS

- [ ] **Step 5: Look at it** at 1280px and 320px with screenshots of the grid, chooser and detail dialog.

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "feat: show WhatsApp templates as equal-size cards"
```
