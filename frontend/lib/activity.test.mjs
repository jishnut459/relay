import test from "node:test";
import assert from "node:assert/strict";
import { activityText } from "./activity.ts";

const event = (action) => ({
  id: 1,
  action,
  created_at: "2026-11-17T10:00:00Z",
  user_id: "owner",
});
const assignment = (from, to) =>
  event(
    `assignment ${JSON.stringify({ from, to, actor: "owner@example.test" })}`,
  );

test("assignment activity names the previous and next assignee and actor", () => {
  assert.equal(
    activityText(assignment("first@example.test", "second@example.test"), []),
    "Conversation reassigned from first@example.test to second@example.test by owner@example.test.",
  );
  assert.equal(
    activityText(assignment("", "second@example.test"), []),
    "Conversation assigned to second@example.test by owner@example.test.",
  );
  assert.equal(
    activityText(assignment("first@example.test", ""), []),
    "Conversation unassigned from first@example.test by owner@example.test.",
  );
});
test("read receipts, no-op assignments and malformed records do not become activity", () => {
  for (const action of [
    "inbound received",
    'conversation {"read":true}',
    "assignment {",
    "assignment null",
    'assignment {"from":3,"to":"x","actor":"y"}',
  ])
    assert.equal(activityText(event(action), []), null);
  assert.equal(activityText(assignment("same", "same"), []), null);
});
test("close and reopen activity uses the actor from the current workspace", () => {
  assert.equal(
    activityText(event('conversation {"status":"closed"}'), [
      { id: "owner", email: "owner@example.test" },
    ]),
    "Conversation closed by owner@example.test.",
  );
  assert.equal(
    activityText(event('conversation {"status":"open"}'), []),
    "Conversation reopened by a teammate.",
  );
});
