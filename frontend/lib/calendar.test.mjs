import test from "node:test";
import assert from "node:assert/strict";
import { dayKey, keyDate, monthGrid } from "./calendar.ts";

test("a month grid starts on Monday", () => {
  // 1 December 2026 is a Tuesday.
  const december = monthGrid(2026, 11);
  assert.equal(december.blanks, 1);
  assert.equal(december.days.length, 31);
  // 1 November 2026 is a Sunday.
  assert.equal(monthGrid(2026, 10).blanks, 6);
  assert.equal(monthGrid(2028, 1).days.length, 29);
});

test("day keys round trip in local time", () => {
  const day = new Date(2026, 0, 5);
  assert.equal(dayKey(day), "2026-01-05");
  assert.equal(keyDate("2026-01-05").getTime(), day.getTime());
});
