# Automations Menu Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put Quick replies and WhatsApp templates under **Automations** in the left navigation.

**Architecture:** Frontend only. The quick reply manager moves out of the inbox popup component so the popup and a new page share it. The existing template page changes where it is reached from.

**Tech Stack:** Next.js, React, Base UI Tabs (`components/ui/tabs.tsx`), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-22-automations-menu-design.md`

## Global Constraints
- No API, database, permission or dependency changes.
- Sub-items and pages are for owner and admin only. Agents keep the Automations coming-soon page.
- Exact copy: `Quick replies`, `Templates`, `Automatic sending is coming soon`.
- The inbox `/` shortcut, lightning button popup and template picker behave as today.
- Tests are written first. Browser tests run in CI (no local stack).

## Review Focus
1. Switching workspace while on either page: show only the new workspace's data.
2. Role is agent and the view is `quick-replies` or `templates`: show the coming-soon page.
3. Popup closed with an unsaved draft: the draft is still offered when reopened.
4. Quick reply list fails to load on the page: error with `Retry loading`, no empty-state claim.
5. Collapsed sidebar and 320 px width: both pages reachable through the tabs, no overflow.

---

### Task 1: Shared quick reply manager

**Files:**
- Create: `frontend/components/quick-reply-library.tsx`
- Modify: `frontend/components/quick-reply-input.tsx`
- Test: `frontend/e2e/quick-replies.spec.ts` (existing, unchanged, is the guard)

**Interfaces (produces):**
- `useQuickReplyLibrary({ base: string, request?: typeof api, reload?: unknown })` returns the list, loading and error state, draft, saved drafts, delete target, `edit`, `save`, `remove`, `reset` (remembers the draft). It lives in the caller so drafts survive the popup closing.
- `<QuickReplyManager library canManage onUse? />`: toolbar (sort, search, Create), delete confirm, form, cards. Without `onUse` no `Use <name>` button is rendered.

- [ ] Move state and markup (current lines 82-92 and 137-270, 539-790) without behaviour change; popup keeps title, close button and `pick`.
- [ ] Run `npm run typecheck && npm run lint && npm run build`. Expected: all pass.
- [ ] Commit `refactor(quick-replies): share the library with a page`.

### Task 2: Navigation, pages and tabs

**Files:**
- Create: `frontend/components/automations-page.tsx`, `frontend/e2e/automations.spec.ts`
- Modify: `frontend/components/workspace-sidebar.tsx`, `frontend/app/page.tsx`, `frontend/app/globals.css`, `frontend/e2e/{journey,navigation,whatsapp-templates}.spec.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces: views `"quick-replies"` and `"templates"`; `<AutomationsPage view base onNavigate />` renders tabs, the line, then the manager or `WhatsAppTemplateLibrary` (keyed by workspace id). `WhatsAppTemplateLibrary` loses `onBack`.

- [ ] Write `automations.spec.ts` with these tests:
  - `owner reaches both pages`: click `Automations` → heading `Quick replies`; sub-item `Templates` → template page; tabs work with the sidebar collapsed and at 320 px with no horizontal overflow.
  - `owner manages quick replies on the page`: create, edit, delete; a 503 on save shows the error and keeps the text; a 503 on load shows `Retry loading`; no `Use` button.
  - `workspace switch shows only its own replies`.
  - `agent sees coming soon`: no sub-items; heading `Automations are coming soon`.
  - `popup draft survives closing`.
- [ ] Update old specs: templates are reached through `Automations` then `Templates`; owner expectations of `Automations are coming soon` change to heading `Quick replies`.
- [ ] Sidebar: sub-items when expanded and `canManageWorkspace` and not preview; Automations stays active on all three views; clicking it opens `quick-replies` for owner and admin.
- [ ] `page.tsx`: route the two views; remove the templates card, `onTemplates`, and the Settings highlight for `templates`. Switching workspace returns to `inbox`, as other pages do.
- [ ] Run `npm test && npm run typecheck && npm run lint && npm run build`. Expected: all pass.
- [ ] Commit `feat(navigation): move quick replies and templates under Automations`.

### Task 3: Ship
- [ ] Push `feat/automations-menu`, open a draft PR, wait for CI (runs the browser tests). Expected: all checks pass.
