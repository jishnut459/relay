import test from "node:test";
import assert from "node:assert/strict";
import { replyWindow } from "./reply-window.ts";
const last = "2026-11-17T00:00:00Z";
const start = Date.parse(last);
test("reply window shows actual remaining hours and minutes", () => {
  assert.equal(replyWindow(last, start).label, "24:00");
  assert.equal(
    replyWindow(last, start + (11 * 60 + 21) * 60000).label,
    "12:39",
  );
  assert.equal(replyWindow(last, start + 24 * 60 * 60000 - 1).label, "00:01");
});
test("missing, invalid and expired reply windows require a template", () => {
  for (const value of [null, undefined, "invalid", last]) {
    const result = replyWindow(value, start + 24 * 60 * 60000);
    assert.equal(result.open, false);
    assert.equal(result.label, "Expired");
  }
  assert.equal(replyWindow(last, start - 3600000).label, "24:00");
});
