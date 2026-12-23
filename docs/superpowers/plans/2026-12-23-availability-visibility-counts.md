# Availability, agent visibility and inbox counts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Per-agent working hours and offline status, agents limited to assigned chats, true inbox counts, and bulk adding of users with a 10-agent limit.

**Architecture:** Availability is computed on demand by a SQL function from `work_hours` and `offline_until`, so routing and lists share one rule and no timed job flips flags. Visibility stays in `can_access_conversation`. Counts come from one new endpoint. Bulk add calls the existing invitation endpoint once per row.

**Tech Stack:** Go, pgx, PostgreSQL 17, River, Next.js, TypeScript, Base UI, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-23-inbox-counts-and-agent-visibility-design.md`
**Mockups (local, temporary):** `C:\Users\jishn\AppData\Local\Temp\claude\s\511512011327\scratchpad\all-screens.html`

## Global Constraints

- One pull request. Branch `feat/agent-availability` from updated `main` (PR #155 is merged). No closing keywords.
- Default hours: Monday to Saturday (days 1-6), start 540, end 1080. Sunday is day 0. Workspace timezone, UTC fallback.
- `work_hours` SQL `NULL` means always available. Never store JSON `null`.
- At most 10 agents per workspace: active agents plus unexpired pending agent invitations. Error text: `This workspace can have at most 10 agents`.
- Unread badge and tab badges are black with white text. Badge caps at `99+`. Tabs are rectangular: All, Open, Unread, Closed.
- No new dependencies or environment variables. Follow `docs/ui-design.md`.
- Every new query is workspace scoped.

## Review Focus

- An owner unassigns a chat by hand: the sweep must not hand it back before the customer writes again (Task 5).
- Go offline before today's shift, after it, or with a bad timezone: the return time is the next real shift start (Task 1).
- Two admins invite at 9 agents at once: exactly one succeeds (Task 4).
- An agent's open chat is reassigned: the thread closes without an error banner (Task 9).
- Working hours with no days, or end not after start: rejected with 400, nothing saved (Task 4).

---

### Task 0: Branch and baseline

- [ ] `git switch main; git pull; git switch -c feat/agent-availability`, keeping the untracked spec and this plan. Commit both as `docs: design availability, visibility and inbox counts`.
- [ ] Start PostgreSQL (`docker compose up -d`), set `TEST_DATABASE_URL` as in `docs/local-mvp.md`, run `go test ./...` in `backend/`. Expected: PASS, with no integration tests skipped.

### Task 1: Availability storage and rules

**Files:**
- Create: `backend/db/migrations/000120_agent_availability.{up,down}.sql`, `backend/internal/support/availability.go`, `availability_test.go`
- Modify: `backend/internal/support/integration_test.go` (rollback/reapply list)

**Interfaces:**
- Produces: columns `workspace_members.work_hours JSONB`, `workspace_members.offline_until TIMESTAMPTZ`, `invitations.work_hours JSONB`.
- Produces: SQL `member_available(w UUID, u UUID, at TIMESTAMPTZ) RETURNS BOOLEAN`.
- Produces: `defaultHours() []routingWindow`; `validHours(h []routingWindow) string` (empty when valid; `nil` valid, empty slice invalid); `nextShift(h []routingWindow, loc *time.Location, now time.Time) (time.Time, bool)`; `shiftStart(h []routingWindow, loc *time.Location, now time.Time) time.Time` (zero when outside hours or `h` is nil).

- [ ] **Step 1: Failing unit test**

```go
func TestNextShift(t *testing.T) {
	ist, _ := time.LoadLocation("Asia/Kolkata")
	at := func(d, h int) time.Time { return time.Date(2026, 12, d, h, 0, 0, 0, ist) } // 21 is a Monday
	for _, c := range []struct{ now, want time.Time }{
		{at(21, 7), at(21, 9)},  // before today's shift
		{at(21, 14), at(22, 9)}, // during a shift
		{at(26, 19), at(28, 9)}, // Saturday evening skips Sunday
	} {
		got, ok := nextShift(defaultHours(), ist, c.now)
		if !ok || !got.Equal(c.want) {
			t.Fatalf("%v: got %v", c.now, got)
		}
	}
	if _, ok := nextShift(nil, ist, at(21, 7)); ok {
		t.Fatal("always-available members have no shift")
	}
}
```

Add `TestMemberAvailable` (database): default hours, `Asia/Kolkata`; true Monday 09:00, false Monday 18:00 and Sunday noon; false while `offline_until` is later than `at`, true after; `NULL` hours always true; profile timezone `Not/AZone` behaves as UTC; unknown member false.

- [ ] **Step 2:** `go test ./internal/support -run 'NextShift|MemberAvailable'`. Expected: FAIL, undefined.
- [ ] **Step 3: Implement.** Migration up:

```sql
ALTER TABLE workspace_members ADD COLUMN work_hours JSONB, ADD COLUMN offline_until TIMESTAMPTZ;
ALTER TABLE invitations ADD COLUMN work_hours JSONB;
UPDATE workspace_members SET work_hours=(SELECT jsonb_agg(jsonb_build_object('day',d,'start',540,'end',1080)) FROM generate_series(1,6) d) WHERE role='agent';
UPDATE invitations SET work_hours=(SELECT jsonb_agg(jsonb_build_object('day',d,'start',540,'end',1080)) FROM generate_series(1,6) d) WHERE role='agent';
UPDATE workspace_members SET offline_until='infinity' WHERE NOT available;

CREATE FUNCTION member_available(w UUID, u UUID, at TIMESTAMPTZ) RETURNS BOOLEAN LANGUAGE plpgsql STABLE AS $$
DECLARE hours JSONB; until_at TIMESTAMPTZ; tz TEXT; wall TIMESTAMP; minute INT;
BEGIN
 SELECT m.work_hours, m.offline_until, coalesce(nullif(s.profile->>'timezone',''),'UTC') INTO hours, until_at, tz
 FROM workspace_members m JOIN workspaces s ON s.id=m.workspace_id WHERE m.workspace_id=w AND m.user_id=u;
 IF NOT FOUND OR coalesce(until_at>at,false) THEN RETURN false; END IF;
 IF hours IS NULL THEN RETURN true; END IF;
 BEGIN wall := at AT TIME ZONE tz; EXCEPTION WHEN invalid_parameter_value THEN wall := at AT TIME ZONE 'UTC'; END;
 minute := extract(hour FROM wall)*60+extract(minute FROM wall);
 RETURN EXISTS(SELECT 1 FROM jsonb_to_recordset(hours) AS h("day" INT,"start" INT,"end" INT)
  WHERE h."day"=extract(dow FROM wall) AND h."start"<=minute AND minute<h."end");
END $$;
```

Down: `UPDATE workspace_members SET available=NOT coalesce(offline_until>now(),false);`, drop the function, drop the three columns. `validHours` reuses the interval checks now in `routingSettings.validationError`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat: store agent working hours and offline status`.

### Task 2: Routing follows each agent

**Files:** Modify `routing.go`, `routing_sweep.go`, `inbox.go` (auto-assign), `routing_test.go`, `routing_sweep_test.go`, `routing_report_test.go`.

**Interfaces:**
- Consumes: `member_available`, `shiftStart`.
- Produces: `routingSettings` without `SkipAway` and `WorkingHours`. Old stored JSON keys are ignored. `withinHours` and `openedAt` are deleted.

- [ ] **Step 1: Failing tests.** In the existing routing suites, replace `available=false` with `offline_until='infinity'` and team-hours cases with member `work_hours`. Add:
  - an inbound chat skips an off-shift agent and goes to the on-shift one;
  - with nobody available in `round_robin`, `least_open` and `team_queue`, the chat stays unassigned and one no-agent reply is queued;
  - **Auto assign** returns 409 `No available agents` when all are off shift;
  - the sweep assigns a waiting chat once an agent is back;
  - a timed-out chat whose assignee is offline or off shift stays with them;
  - the timeout counts from the assignee's shift start, not from the night before.
- [ ] **Step 2:** `go test ./internal/support -run Routing`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `pick` and the auto-assign query, replace the `available` condition with `member_available(m.workspace_id,m.user_id,now())`. Pass the sweep's `now` into `pick` as a parameter so tests control time. In `routeInbound`, drop the outside-hours case; in the queue case call `pick` only to decide whether to set `fallback`. In `sweepChat`, return when the current assignee is not available, and raise `since` to `shiftStart` of the assignee's `work_hours`.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat: route chats by each agent's availability`.

### Task 3: Availability API

**Files:** Modify `server.go` (`availability`, `members`); test in `availability_test.go`.

**Interfaces:**
- Consumes: `nextShift`.
- Produces: `PATCH /api/v1/workspaces/{workspace}/availability` with `{"available": bool, "until"?: RFC3339}`, 204.
- Produces: member JSON `available` (computed now), `offline` (bool), `offline_until` (RFC3339 or null; null when indefinite), `work_hours` (array or null). `assigned_only` removed.

- [ ] **Step 1: Failing tests:** offline without `until` returns the next shift start for an agent with hours; indefinite for an owner and for an always-available agent; offline with a future `until` is stored as sent; past `until` or `until` with `available:true` gives 400; `available:true` outside hours clears `offline` and leaves `available` false; a caller changes only their own row in that workspace.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.** Indefinite is `'infinity'`. In the members query use `CASE WHEN offline_until>now() AND isfinite(offline_until) THEN offline_until END`.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat: let people go offline until a chosen time`.

### Task 4: Working hours on invitations, and the agent limit

**Files:** Modify `users.go`, `users_test.go`.

**Interfaces:**
- Consumes: `defaultHours`, `validHours`.
- Produces: invite and member PATCH accept `work_hours` (`json.RawMessage`: absent keeps the current value or the default for a new agent; `null` means always; array replaces). Invitation JSON includes `work_hours`.
- Produces: `const maxAgents = 10`; `agentPlaces(ctx context.Context, tx pgx.Tx, workspace string) (int, error)`.

- [ ] **Step 1: Failing tests:**
  - absent hours give an agent `defaultHours()`; explicit `null` stays `NULL`; accept copies hours to the member;
  - `[]` and `start >= end` give 400 and save nothing;
  - admins always get `NULL`; agent to admin clears hours; admin to agent gets the default;
  - an agent sending a member PATCH gets 403;
  - with 10 places used, invite gives 409; an admin invite still succeeds; role change admin to agent gives 409;
  - resending an expired agent invitation with 10 places used gives 409; resending an unexpired one succeeds;
  - a workspace seeded with 11 agents keeps them and rejects new ones; revoking or removing frees a place;
  - two concurrent invites at 9 places: statuses are exactly one 201 and one 409;
  - another workspace is unaffected.
- [ ] **Step 2:** `go test ./internal/support -run UserManagement`. Expected: FAIL.
- [ ] **Step 3: Implement.** All checks run under the existing workspace lock. Acceptance refuses only when agent members already number `maxAgents`. Remove `AssignedOnly` from `accessInput` and from all writes; keep accepting the field so old clients do not get 400.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat: set agent hours at invitation and limit agents to 10`.

### Task 5: Agents see only assigned chats

**Files:** Create `000121_agent_visibility.{up,down}.sql`; modify `routing_sweep.go`, `users_test.go`, `integration_test.go` and any test that expects agents to see other chats.

**Interfaces:**
- Produces: SQL `in_conversation_team(w UUID,u UUID,c UUID)`: owner or admin, or a member of the default team or the chat's team.
- Produces: `can_access_conversation` = owner or admin, or (`assigned_to=u` and `in_conversation_team`).

- [ ] **Step 1: Failing tests:** an agent gets an empty list and 404 on get, messages, send, media and audit for unassigned and teammate chats; access ends on reassignment; owner and admin keep access; a chat an owner unassigned by hand stays unassigned after a sweep.
- [ ] **Step 2:** Run `go test ./internal/support`. Expected: FAIL.
- [ ] **Step 3: Implement** both functions. In `waitingChats`, the hand-unassigned clause must call `in_conversation_team` instead of `can_access_conversation`; otherwise it never matches for an agent. Down migration restores the function body from `000010` and drops `in_conversation_team`.
- [ ] **Step 4:** Run `go test ./...` and `go vet ./...`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: limit agents to their assigned chats`.

### Task 6: True counts and unread filter

**Files:** Modify `inbox.go`, `server.go`; create `counts_test.go`.

**Interfaces:**
- Produces: `GET /api/v1/workspaces/{workspace}/conversations/counts?assigned=me|unassigned|` returning `{"all","open","unread","closed","badge"}`. The first four count chats under the owner filter. `badge` sums unread messages in accessible chats that are unassigned or assigned to the caller.
- Produces: `conversations?unread=true` filters `unread>0`.

- [ ] **Step 1: Failing test** `TestInboxCounts`: 60 chats give `all` 60 although the list returns 50; an unread chat older than the first 50 appears with `unread=true`; an agent's counts cover only their chats; an owner's `badge` excludes teammates' chats; other workspaces are excluded; invalid `assigned` gives 400.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement** with one query using `count(*) FILTER`, restricted by `can_access_conversation`.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat: return true inbox counts`.

### Task 7: Profile menu status

**Files:** Modify `frontend/lib/api.ts`, `components/workspace-header.tsx`, `app/page.tsx`; create `components/availability-menu.tsx`, `lib/availability.ts`, `lib/availability.test.mjs`.

**Interfaces:**
- Consumes: Task 3 API.
- Produces: `Member` gains `offline`, `offline_until`, `work_hours`; loses `assigned_only`. `describeStatus(member: Member): {name: "Online"|"Offline", detail: string}`; `describeHours(hours: Window[] | null): string`.

- [ ] **Step 1: Failing test:** `describeHours(defaultDays)` is `Mon to Sat, 09:00 to 18:00`; `null` is `Always available`; non-consecutive days are listed by name; off shift gives name `Offline`, detail `Outside working hours`; offline with a time gives `Until <day date, time>`.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** the menu as in mockup screen 2: status panel, **Go offline** with **My next shift** or **A date and time**, and **Go online**. **Go online** is hidden outside working hours. The avatar dot shows availability. Refetch members on menu open and after each change. Remove the **Set yourself away** button from `app/page.tsx`.
- [ ] **Step 4:** `npm test; npm run typecheck; npm run lint`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: go offline from the profile menu`.

### Task 8: Add users, hours, and removed settings

**Files:** Modify `components/user-management.tsx`, `onboarding.tsx`, `team-routing.tsx`, `lib/api.ts`; create `components/working-hours.tsx`, `components/add-users.tsx`, `lib/invite-rows.ts`, `lib/invite-rows.test.mjs`; delete `components/setup-hours.tsx`.

**Interfaces:**
- Produces: `<WorkingHours value={Window[] | null} onChange={(v) => void} />`.
- Produces: `parsePasted(text: string): {name: string, email: string}[]` and `rowProblems(rows, existingEmails: string[]): (string | "")[]`.

- [ ] **Step 1: Failing tests:** tab-separated and `name, email` lines parse; a lone email gets an empty name; blank lines are dropped; repeated, invalid and existing emails are each flagged, ignoring case.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** mockup screens 3 to 7. **Add users** posts one invitation per row in order; successful rows leave the dialog and failed rows stay with the server message. Show `N of 10 agent places used` and disable sending when agent rows exceed the places left. Remove the visibility checkbox and **Chat visibility** column; add **Working hours** and status columns. Remove setup hours from onboarding, and team hours and **Skip away teammates** from routing. Change the Teams tab note to `Agents see only chats assigned to them.`
- [ ] **Step 4:** `npm test; npm run typecheck; npm run lint; npm run build`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: add several users at once with working hours`.

### Task 9: Inbox tabs, counts and badge

**Files:** Modify `components/inbox.tsx`, `workspace-sidebar.tsx`, `app/page.tsx`, `app/globals.css`, `app/preview/inbox/fixtures.ts`, `inbox-preview.tsx`, `lib/api.ts`.

**Interfaces:**
- Consumes: Task 6 API.
- Produces: `type InboxCounts = {all: number; open: number; unread: number; closed: number; badge: number}`; `Inbox` gains `role: Workspace["role"]`; `WorkspaceSidebar` gains `unread: number`.

- [ ] **Step 1:** Update `e2e/inbox-layout.spec.ts`: each tab shows its count; the Team Inbox nav item shows the badge on the Reports page; an agent has no **Filter assignment** control; reassigning an agent's open chat closes it with no alert.
- [ ] **Step 2:** `npx playwright test inbox-layout`. Expected: FAIL.
- [ ] **Step 3: Implement** mockup screen 1. Delete the `N chats · N unread` and `Showing N chats` lines. The Unread tab requests `unread=true`, including **Load more**. Agents get `assigned=me` with no dropdown or unassigned notice. Fixtures answer the counts path.
- [ ] **Step 4:** Run the spec again. Expected: PASS.
- [ ] **Step 5:** Commit `feat: show true counts on inbox tabs and the menu`.

### Task 10: Browser specs, docs and pull request

**Files:** `frontend/e2e/*.spec.ts`, `scripts/openapi.mjs`, `docs/openapi.yaml`, `docs/local-mvp.md`.

- [ ] Update `user-management.spec.ts` (no visibility checkbox; bulk add), `whatsapp-routing.spec.ts` (no **Skip away teammates**), and any spec where an agent opens an unassigned chat (assign it first).
- [ ] In `openapi.mjs`, add the counts path, `unread`, the availability body and `work_hours`; drop `skip_away`, `working_hours`, `assigned_only`. Run `node scripts/openapi.mjs` and `npx @redocly/cli@1.27.0 lint docs/openapi.yaml`.
- [ ] Rewrite the affected sections of `docs/local-mvp.md`. Document migrations 000120 and 000121: stop API and workers, back up, migrate, deploy; rollback is `down 1` twice with the previous app, which loses hours and restores team visibility. Note that existing agents get default hours and lose sight of unassigned chats.
- [ ] Run `go test ./...`, `go vet ./...`, `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, `docker compose config --quiet`, `docker compose up --build -d`, check `/healthz` and the frontend, then `npm run test:e2e`. Expected: all pass.
- [ ] Push and open a draft PR. Mark it ready only after Verify passes.
