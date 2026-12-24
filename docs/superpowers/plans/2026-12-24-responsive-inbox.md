# Responsive Team Inbox Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Team Inbox comfortable on phones, tablets and small laptops without changing the desktop layout.

**Architecture:** One hook, `useScreen()`, decides the screen range and drives both behaviour and CSS (through `data-screen` on `.workspace-shell`). Drafts move out of `Inbox` into page-level memory. One small history controller handles device Back for every open layer. Existing dialogs gain side and sheet positions.

**Tech Stack:** Next.js 15.5, React 19, Base UI 1.9, Tailwind 4, Node test runner, Playwright 1.65.

**Spec:** `docs/superpowers/specs/2026-12-24-responsive-inbox-design.md`

**Issue:** #168

## Global Constraints

- Ranges: phone up to 720 px, or a touch screen up to 500 px tall and 1000 px wide; tablet 721–1000 px; laptop 1001–1279 px; desktop 1280 px and up.
- The 1000 px cap on the height rule is deliberate: a tablet held sideways must not switch to the phone layout when its keyboard shrinks the page.
- Touch controls are at least 44 px, text fields 16 px, list text at least 12 px.
- No visual change at 1280 px and above except the "Draft" label.
- Drafts stay in memory. Never write them to browser storage or browser history.
- No new dependencies, backend changes or migrations.
- The composer textarea must stay the same mounted element in every range, so rotating or opening the keyboard keeps focus.
- Do not commit the unrelated local edit to `AGENTS.md`.
- PR text uses `Refs #168`, never `Closes`.

## Review Focus

1. Back pressed twice quickly, or Forward pressed after closing a chat: close one layer per press; never reopen a chat. (Task 3)
2. A dialog that refuses to close while saving when Back is pressed: stay in Relay with the dialog open, and let the next Back work. (Task 3)
3. A reply or upload that finishes after the user moved to another chat or page: only the original chat changes. (Task 2)
4. The keyboard opening on a tablet, or a phone rotating mid-sentence: keep the text, focus and open chat. (Tasks 4 and 7)
5. An agent opening More: no Reports entry. (Task 5)

## Files

| File | Responsibility |
|---|---|
| `frontend/lib/screen.ts`, `components/use-screen.ts` | Screen ranges |
| `frontend/lib/drafts.ts`, `components/use-drafts.ts` | Draft rules and page-level state |
| `frontend/lib/back-stack.ts`, `components/use-back-layer.ts` | Device Back |
| `frontend/components/ui/dialog.tsx` | Sheet and side positions, Back support |
| `frontend/components/mobile-navigation.tsx` | Bottom bar and More sheet |
| `frontend/components/assignment-controls.tsx` | Assignment form shared by popover and sheet |
| `frontend/components/use-visual-viewport.ts` | iPhone keyboard height |
| `frontend/components/inbox.tsx`, `active-chat-header.tsx`, `workspace-sidebar.tsx`, `workspace-header.tsx`, `app/page.tsx`, `app/layout.tsx`, `app/globals.css`, `app/preview/inbox/inbox-preview.tsx` | Existing screens |
| `frontend/e2e/navigate.ts`, `frontend/e2e/responsive-inbox.spec.ts` | Shared navigation helper and new browser tests |

Commands below run from `frontend/`. Browser tests need the local stack (`docker compose up --build -d` from the repository root). Preview tests need `npm run dev` with `E2E_RELAY_PREVIEW=1`.

---

## Pull request 1: Drafts, device Back and the Return key

Branch: `feat/responsive-inbox-behaviour`. Include the spec and this plan. Before editing, capture 1280 and 1440 px inbox screenshots into the ignored `test-results/before/` for the final comparison.

### Task 1: Screen ranges and the Return key

**Files:** Create `lib/screen.ts`, `lib/screen.test.mjs`, `components/use-screen.ts`, `e2e/responsive-inbox.spec.ts`. Modify `lib/composer.ts`, `lib/composer.test.mjs`, `components/quick-reply-input.tsx`.

**Produces:**
- `type Screen = "phone" | "tablet" | "laptop" | "desktop"`
- `screenFor(size: { width: number; height: number; touch: boolean }): Screen`
- `useScreen(): Screen`, with `"desktop"` as the server value; updates on `resize` and on pointer change
- `useTouchKeyboard(): boolean`, true for `(hover: none) and (pointer: coarse)`
- `isSendKey(event)` gains `touch?: boolean`

- [ ] **Step 1: Write failing unit tests**

```js
test("screen ranges", () => {
  const at = (width, height = 900, touch = false) => screenFor({ width, height, touch });
  assert.deepEqual([320, 720, 721, 1000, 1001, 1279, 1280].map((w) => at(w)),
    ["phone", "phone", "tablet", "tablet", "laptop", "laptop", "desktop"]);
  assert.equal(at(844, 390, true), "phone");     // phone held sideways
  assert.equal(at(844, 390, false), "tablet");   // short desktop window
  assert.equal(at(1180, 400, true), "laptop");   // tablet with its keyboard open
});
// composer.test.mjs
assert.equal(isSendKey(key({ touch: true })), false);
```

- [ ] **Step 2:** Run `npm test`. Expected: the new assertions fail.
- [ ] **Step 3:** Implement. Use `useSyncExternalStore`. Pass `touch` from `useTouchKeyboard()` in `quick-reply-input.tsx`, and set `enterKeyHint="enter"` on touch. Picking a highlighted `/` suggestion with Return still works.
- [ ] **Step 4: Browser test** `"Return adds a line on a touch keyboard"`: in a context with `hasTouch: true, isMobile: true` at 390 × 844, fill "First", press Enter, type "second"; expect `"First\nsecond"` and zero message POSTs; tapping Send posts once.
- [ ] **Step 5:** Run `npm test` and the new browser test. Expected: pass, and the existing "Enter sends one reply or note" test still passes.
- [ ] **Step 6:** Commit `feat: add a new line with Return on touch keyboards`.

### Task 2: A draft for each chat

**Files:** Create `lib/drafts.ts`, `lib/drafts.test.mjs`, `components/use-drafts.ts`. Modify `components/inbox.tsx`, `app/page.tsx`, `app/preview/inbox/inbox-preview.tsx`, `app/globals.css`.

**Produces:**
```ts
type Mode = "reply" | "note";
type Content = { body: string; media: string };
type ChatDraft = { mode: Mode; reply: Content; note: Content };
type Drafts = Record<string, ChatDraft>;            // keyed by conversation ID
emptyDraft: ChatDraft
edit(drafts: Drafts, id: string, mode: Mode, change: Partial<Content>): Drafts
setMode(drafts: Drafts, id: string, mode: Mode): Drafts
clearSent(drafts: Drafts, id: string, mode: Mode, sent: Content): Drafts
unsentReply(drafts: Drafts, id: string): string     // text, "Attachment", or ""
useDrafts(base: string): { drafts: Drafts; update: (change: (d: Drafts) => Drafts) => void }
```
`Inbox` gains the prop `draftStore: ReturnType<typeof useDrafts>`.

- [ ] **Step 1: Write failing unit tests**

```js
test("drafts stay with their chat and mode", () => {
  let d = edit({}, "a", "reply", { body: "Hi" });
  d = edit(d, "a", "note", { body: "Ask Meera" });
  d = edit(d, "b", "reply", { media: "m1" });
  assert.equal(d.a.reply.body, "Hi");
  assert.equal(d.a.note.body, "Ask Meera");
  assert.equal(unsentReply(d, "a"), "Hi");
  assert.equal(unsentReply(d, "b"), "Attachment");
});
test("a finished send clears only what was sent", () => {
  const d = edit(edit({}, "a", "reply", { body: "Hi" }), "b", "reply", { body: "Yo" });
  assert.equal(clearSent(d, "a", "reply", { body: "Hi", media: "" }).b.reply.body, "Yo");
  assert.equal(unsentReply(clearSent(d, "a", "reply", { body: "Hi", media: "" }), "a"), "");
  assert.equal(clearSent(d, "a", "reply", { body: "Older", media: "" }).a.reply.body, "Hi");
});
```

- [ ] **Step 2:** Run `npm test`. Expected: fail, module missing.
- [ ] **Step 3:** Implement `lib/drafts.ts` and `useDrafts`. The hook lives in `Home`, stores the `base` it belongs to, clears when `base` changes, and ignores `update` calls made by an older `base`. Sign-out already empties `wid`, which changes `base`.
- [ ] **Step 4:** In `inbox.tsx`, replace `body`, `media`, `note` and `modeDrafts` with the store. Remove their resets from the selection effect. Capture chat ID, mode and content when a send or upload starts, and apply the result to that chat without a `currentSelection` check.
- [ ] **Step 5:** In list rows other than the open chat, show `Draft:` and the text in place of the preview when `unsentReply` is not empty.
- [ ] **Step 6:** When the open chat returns 403 or 404, return to the list and show `This chat is no longer available to you.` with `role="status"` in the list pane. It clears when another chat opens. Also show `loadError` in the list pane when the thread pane is hidden; today it is invisible there.
- [ ] **Step 7: Browser tests** in `responsive-inbox.spec.ts`:
  - `"a draft survives leaving a chat and visiting another page"`: reply text, note text, attachment and selected mode return; the row shows `Draft:`; after reload the draft is gone and `localStorage` and `sessionStorage` never contained its text.
  - `"a failed send keeps the draft"`: 503 on send; text remains after switching chats.
  - `"late results return to their own chat"`: hold a send and, separately, an upload; switch chat; release; chat B's draft is unchanged and chat A is cleared or has the attachment.
  - `"losing access returns to the list with a reason"`.
- [ ] **Step 8:** Run `npm test`, then `npx playwright test responsive-inbox inbox-usability inbox-refresh quick-replies`. Expected: pass.
- [ ] **Step 9:** Commit `feat: keep a draft for each chat`.

### Task 3: Device Back

**Files:** Create `lib/back-stack.ts`, `lib/back-stack.test.mjs`, `components/use-back-layer.ts`. Modify `components/ui/dialog.tsx`, `components/inbox.tsx`.

**Produces:**
- `createBackStack(history: Pick<History, "state" | "pushState" | "go">, schedule: (run: () => void) => void)` returning `{ add(onBack: () => void): () => void; popped(): void }`
- `useBackLayer(active: boolean, onBack: () => void): void`

**Rules the stack follows:**
- Each entry stores only a number, `relayDepth`, in `history.state`. Always use `window.history.pushState`, which Next.js patches; entries without its marker cause a full reload.
- Adding or removing a layer schedules one reconcile with `setTimeout(0)`. It pushes entries when history is shallower than the open layers, or calls `go(-difference)` when deeper. Closing one sheet and opening another in the same tick therefore changes nothing.
- On `popstate` caused by our own `go`, do nothing except reconcile. On a user Back, call `onBack` for the layers above the new depth, top first, then reconcile. A layer that refused to close gets its entry back.
- On Forward, history is deeper than the open layers, so reconcile returns. Nothing reopens.
- The first mount reconciles once, which clears entries left by a reload.

- [ ] **Step 1: Write failing unit tests** with a fake history and a manual scheduler: `"one Back closes only the top layer"`, `"closing by button removes its entry"`, `"swapping sheets keeps one entry"`, `"Forward does not reopen a layer"`, `"a layer that refuses to close stays protected"`, `"leftover entries are cleared after a reload"`, `"two quick Backs close two layers"`. Each asserts the `onBack` calls and the final `relayDepth`.
- [ ] **Step 2:** Run `npm test`. Expected: fail, module missing.
- [ ] **Step 3:** Implement the stack and hook. Register in `useLayoutEffect`; keep the latest `onBack` in a ref.
- [ ] **Step 4:** In `Dialog`, track open state for controlled and uncontrolled use, pass Base UI's `actionsRef`, and call `useBackLayer(open && screen === "phone", () => actionsRef.current?.close())`. Keep forwarding a caller's `onOpenChange` arguments unchanged.
- [ ] **Step 5:** In `inbox.tsx`, call `useBackLayer(!!selected && onePane, () => setSelected(""))`. In this pull request `onePane` is phone or tablet; Task 4 narrows it to phone.
- [ ] **Step 6: Browser tests** at 390 px: `"Back closes the sheet, then the chat, then leaves"`, starting from `about:blank`; `"Forward does not reopen a chat"`; `"the on-screen arrow leaves no extra Back step"`; `"Back during a save keeps the dialog"`, using the Create quick reply dialog with a held request.
- [ ] **Step 7:** Run `npm test` and the full browser suite. Expected: pass.
- [ ] **Step 8:** Commit `feat: close chats and dialogs with device Back`. Run all checks in **Before each pull request**, then open the first PR.

---

## Pull request 2: Layouts and navigation

Branch: `feat/responsive-inbox-layouts`, from updated `main`.

### Task 4: Side-by-side tablet, icon rail and contact panel

**Files:** Modify `app/page.tsx`, `app/preview/inbox/inbox-preview.tsx`, `app/globals.css`, `components/inbox.tsx`, `components/active-chat-header.tsx`, `components/ui/dialog.tsx`, `docs/ui-design.md`; tests `e2e/responsive-inbox.spec.ts`, `inbox-layout.spec.ts`, `inbox-usability.spec.ts`, `navigation.spec.ts`, `relay-preview.spec.ts`.

**Produces:** `data-screen={screen}` on both `.workspace-shell` elements; `DialogContent` prop `side?: "center" | "right" | "bottom" | "full"`, default `"center"`.

- [ ] **Step 1: Write failing browser tests**
  - `"a tablet shows list and chat together"` at 768, 820 and 1000 px: both visible, rail 64 px, list 270 px, no Back button; tapping a second row changes the chat.
  - `"contact details slide in from the right"` at 820 and 1180 px: dialog 340 px wide, right edge at the viewport edge, full height; Escape returns focus to the trigger.
  - `"resizing keeps the chat, draft and focus"`: 820 to 390 to 1280 px with a focused half-written reply.
  - `"no sideways scrolling"` at 320, 390, 768, 820, 1024, 1180, 1280 and 1440 px, with the name `Venkatanarasimharajuvaripeta Traders`.
- [ ] **Step 2:** Run them. Expected: fail.
- [ ] **Step 3:** Key the inbox and shell rules in `globals.css` on `[data-screen]`. Delete the replaced inbox rules at 1000 px and 720 px. Leave rules for other pages alone. The icon rail hides labels visually and keeps accessible names and tooltips.
- [ ] **Step 4:** Add `side` positions to `DialogContent`, with reduced-motion support. Contact details use `right` on tablet and laptop, `full` on phone. Replace the 1280 px `matchMedia` calls in `active-chat-header.tsx` with `useScreen()`.
- [ ] **Step 5:** Narrow `onePane` to phone. The preview starts with no open chat only on a phone.
- [ ] **Step 6:** Update old assertions that expect one pane or a visible rail label at 768–1000 px. At 844 × 390 without touch, the layout is the tablet one. Update the Workspace rule in `docs/ui-design.md`.
- [ ] **Step 7:** Run the full browser suite and preview tests. Expected: pass.
- [ ] **Step 8:** Commit `feat: show list and chat together on tablets`.

### Task 5: Phone bottom bar

**Files:** Create `components/mobile-navigation.tsx`, `e2e/navigate.ts`. Modify `components/workspace-sidebar.tsx`, `workspace-header.tsx`, `inbox.tsx`, `app/page.tsx`, `app/layout.tsx`, `app/preview/inbox/inbox-preview.tsx`, `app/globals.css`, `docs/ui-design.md`; every spec that uses "Expand navigation" (`automations`, `inbox-usability`, `navigation`, `onboarding`, `relay-preview`, `whatsapp-templates`).

**Produces:**
- `MobileNavigation({ view, navigate, canManageWorkspace, preview, unread })`
- `Inbox` prop `onChatOpenChange?: (open: boolean) => void`; it reports `false` on unmount
- `openPage(page: Page, name: string): Promise<void>` in `e2e/navigate.ts`: uses the visible button, or opens More first

- [ ] **Step 1: Write failing browser tests** at 390 px
  - `"phone navigation reaches every page"`: bar order is Inbox, Contacts, Automations, More; More contains Campaigns, Reports and Workspace settings; `aria-current="page"` is on the current item, and on More for its pages; each target is at least 44 × 44 px.
  - `"agents do not see Reports"`.
  - `"the bars hide while a chat is open"`: the Relay top bar and bottom bar are hidden, and return after Back.
  - `"the last control on a page clears the bottom bar"`: scroll Settings to the end; its last button is not covered.
  - `"setup can be left on a phone"`.
- [ ] **Step 2:** Run them. Expected: fail.
- [ ] **Step 3:** Move the navigation items and their access rules into one shared list used by the rail and the bar. Automations keeps opening `templates` for owners and admins. The accessible name of the first item stays `Team Inbox`; its visible label is `Inbox`.
- [ ] **Step 4:** Render the bar on phones inside `<nav aria-label="Main navigation">`, and the rail otherwise. Remove the drawer, `sidebarExpanded`, `onExpandNavigation`, the backdrop and their CSS. Export `viewport` from `app/layout.tsx` with `width: "device-width"`, `initialScale: 1`, `viewportFit: "cover"`, `interactiveWidget: "resizes-content"`; pad the bar, page and top bar with the safe-area values.
- [ ] **Step 5:** Move the affected specs to `openPage`. Update the drawer rule in `docs/ui-design.md`.
- [ ] **Step 6:** Run all checks, the full browser suite and preview tests. Expected: pass.
- [ ] **Step 7:** Commit `feat: replace the phone drawer with a bottom bar` and open the second PR.

---

## Pull request 3: Phone chat

Branch: `feat/responsive-inbox-phone-chat`, from updated `main`.

### Task 6: One-row header

**Files:** Create `components/assignment-controls.tsx`. Modify `components/active-chat-header.tsx`, `app/globals.css`, `e2e/chat-controls.ts`, `e2e/responsive-inbox.spec.ts`, affected specs.

**Produces:** `AssignmentControls({ conversation, teams, members, user, busy, onUpdate })`, moved unchanged from the popover.

- [ ] **Step 1: Write failing browser tests** at 320 and 390 px
  - `"the phone header stays on one row"`: height at most 64 px with the long name; Back, Resolve and More fully visible and at least 44 px; the name shows `left to reply` or `Reply window closed`.
  - `"chat actions work from sheets"`: tapping the name opens contact details; More offers Assigned to, Contact details and Conversation history; changing the assignee updates the chat; closing a sheet returns focus to More; one Back closes a sheet reached through More.
- [ ] **Step 2:** Run them. Expected: fail.
- [ ] **Step 3:** On phones, hold one state value, `sheet: "" | "more" | "assign" | "contact" | "history"`, so only one sheet is open. More and Assign use `side="bottom"`; Contact and History use `side="full"`. Other ranges keep the current header.
- [ ] **Step 4:** Make `assignAgent` in `chat-controls.ts` work through More when "Manage assignment" is not visible.
- [ ] **Step 5:** Run the new tests and `inbox-layout journey`. Expected: pass.
- [ ] **Step 6:** Commit `feat: fit the phone chat header on one row`.

### Task 7: Compact composer, keyboard and touch sizes

**Files:** Create `components/use-visual-viewport.ts`. Modify `components/inbox.tsx`, `app/globals.css`, `app/page.tsx`, `app/preview/inbox/inbox-preview.tsx`, `e2e/responsive-inbox.spec.ts`, affected specs.

**Produces:** `useVisualViewport(active: boolean): void`, which sets `--viewport-height` and `--viewport-top` on the document element and removes them when inactive.

- [ ] **Step 1: Write failing browser tests** at 320 and 390 px with touch
  - `"the phone composer is compact"`: at most 120 px tall when empty; Reply, Private note, "+" and Send visible and at least 44 px; six lines grow the box, and 30 lines stop at 160 px and scroll.
  - `"the add sheet reaches every tool"`: "+" (`Add to message`) offers Attach file, Message templates, Quick replies and Add emoji; each works, and emoji lands at the cursor.
  - `"warnings stay visible"`: expired window, disconnected and uncertain delivery.
  - `"a shorter page keeps Send and the latest message visible"`: change 390 × 844 to 390 × 480 with the reply focused.
  - `"a phone held sideways uses the phone layout"` at 844 × 390 with touch: one pane, draft and focus kept after rotating.
  - `"text fields and list text are readable"`: inputs are at least 16 px and list text at least 12 px at 390 and 820 px.
- [ ] **Step 2:** Run them. Expected: fail.
- [ ] **Step 3:** Rearrange the existing composer with CSS and conditional tool buttons; never swap the textarea. Keep one always-mounted file input, and open it from the sheet with `click()`. On phones the emoji picker opens in a bottom sheet. Opening a tool from Private note switches to Reply only for templates and quick replies, as today.
- [ ] **Step 4:** Where `CSS.supports("field-sizing", "content")` is false, set the textarea height from `scrollHeight`, capped at 160 px.
- [ ] **Step 5:** Implement `useVisualViewport` for phones and tablets with an open chat, since iPhone and iPad keyboards cover the page instead of resizing it. Ignore updates while `visualViewport.scale` is not 1, so pinch zoom works. The inbox shell uses the variables with `100dvh` as fallback.
- [ ] **Step 6:** Apply the 44 px and 16 px rules on phone, tablet and `(pointer: coarse)`, including contact detail buttons and dialogs.
- [ ] **Step 7:** Run the full browser suite and preview tests. Expected: pass.
- [ ] **Step 8:** Commit `feat: compact the phone composer`.

### Task 8: Final review

- [ ] **Step 1:** Compare 1280 and 1440 px screenshots with `test-results/before/`. Expected: no difference except "Draft" labels.
- [ ] **Step 2:** Complete a reply, a note and an assignment by keyboard alone at 390, 820 and 1280 px. Check 200% zoom, forced colours and reduced motion.
- [ ] **Step 3:** Run every check below and open the third PR.
- [ ] **Step 4:** After deployment to staging, ask the user to send a reply and a note from a real iPhone and Android phone with the keyboard open. Record the result on #168. Leave the issue open until both pass.

---

## Before each pull request

```bash
npm test && npm run typecheck && npm run lint && npm run build && npm run format:check
npm run test:e2e
```

If `format:check` already fails on `main`, format only the changed files and say so in the PR. Rollback is a revert, newest pull request first.

## Known limit

A browser cannot reliably tell when a tablet has a physical keyboard but no trackpad. There, Return adds a line and the Send button sends.
