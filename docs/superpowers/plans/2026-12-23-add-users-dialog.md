# Add users dialog polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans.

**Goal:** Consistent spacing and controls in the Add users dialog, with time dropdowns.

**Spec:** `docs/superpowers/specs/2026-12-23-add-users-dialog-design.md`

## Global Constraints
- 8px inside a section, 16px between sections.
- Times in 30-minute steps; an off-step saved time is kept, not rounded.
- No API, data or validation changes.

## Review Focus
- Saved time off the half hour (for example 09:15) stays selectable.
- Start at or after end is still rejected by the server; behaviour unchanged.
- 390px wide screen: no horizontal scroll (existing e2e check).

### Task 1: Time options
**Files:** `frontend/lib/availability.ts`, `frontend/lib/availability.test.mjs`
**Produces:** `timeOptions(current: number): number[]`, `clock12(minutes: number): string`
- [ ] Test: 48 options from 0 to 1410; `timeOptions(555)` includes 555 in order; `clock12(0)` is `12:00 AM`, `clock12(720)` is `12:00 PM`, `clock12(1080)` is `6:00 PM`. Run `npm run test`, expect FAIL.
- [ ] Implement, run, expect PASS. Commit.

### Task 2: Dialog layout and controls
**Files:** `frontend/components/working-hours.tsx`, `add-users.tsx`, `user-management.tsx`, `frontend/e2e/user-management.spec.ts`
- [ ] e2e: pick `8:30 AM` from the start dropdown in Add users and expect the member row to read `Mon to Sat, 08:30 to 18:00`.
- [ ] `Select` for start and end; labels `flex flex-col gap-2`; centred team checkboxes; "People" heading; bordered 40px delete; left "+ Add another"; "Use the same hours for everyone" under Working hours.
- [ ] `npm run typecheck`, `npm run lint`, `npm run build`, `npm run test`, e2e. Commit.
