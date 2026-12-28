import test from "node:test";
import assert from "node:assert/strict";
import { readPath, screenPath } from "./screens.ts";

test("an address leads back to its workspace and screen", () => {
  assert.deepEqual(readPath(screenPath("abc", "settings/team")), {
    workspace: "abc",
    screen: "settings",
    section: "team",
  });
  assert.deepEqual(readPath(screenPath("abc", "inbox")), {
    workspace: "abc",
    screen: "inbox",
    section: "",
  });
});

test("the entry page has no workspace", () => {
  assert.equal(readPath("/").workspace, "");
  assert.equal(screenPath(undefined, "templates"), "/");
});
