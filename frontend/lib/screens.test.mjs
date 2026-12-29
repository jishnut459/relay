import test from "node:test";
import assert from "node:assert/strict";
import { readPath, screenPath } from "./screens.ts";

test("an address leads back to its workspace and screen", () => {
  assert.deepEqual(readPath(screenPath("abc", "settings/team")), {
    workspace: "abc",
    screen: "settings",
    item: "team",
    action: "",
  });
  assert.deepEqual(readPath(screenPath("abc", "inbox")), {
    workspace: "abc",
    screen: "inbox",
    item: "",
    action: "",
  });
});

test("the entry page has no workspace", () => {
  assert.equal(readPath("/").workspace, "");
  assert.equal(screenPath(undefined, "templates"), "/");
});

test("an item's key can hold any character", () => {
  const key = "order sent/50%:en_US";
  const path = screenPath("abc", `templates/${encodeURIComponent(key)}/edit`);
  assert.equal(readPath(path).item, key);
  assert.equal(readPath(path).action, "edit");
  assert.equal(readPath("/w/abc/inbox/%E0%A4%A").item, "%E0%A4%A");
});
