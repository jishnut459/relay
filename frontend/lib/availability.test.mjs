import test from "node:test";
import assert from "node:assert/strict";
import {
  defaultHours,
  describeHours,
  describeStatus,
  inHours,
} from "./availability.ts";

test("hours read as a short sentence", () => {
  assert.equal(describeHours(defaultHours()), "Mon to Sat, 09:00 to 18:00");
  assert.equal(describeHours(null), "Always available");
  assert.equal(
    describeHours([
      { day: 1, start: 720, end: 1260 },
      { day: 3, start: 720, end: 1260 },
    ]),
    "Mon, Wed, 12:00 to 21:00",
  );
});
test("status says why someone is offline", () => {
  const base = { offline: false, offline_until: null, work_hours: null };
  assert.equal(describeStatus({ ...base, available: true }).name, "Online");
  assert.deepEqual(describeStatus({ ...base, available: false }), {
    name: "Offline",
    detail: "Outside working hours",
  });
  assert.deepEqual(
    describeStatus({ ...base, available: false, offline: true }),
    { name: "Offline", detail: "Until you go online" },
  );
  assert.match(
    describeStatus({
      ...base,
      available: false,
      offline: true,
      offline_until: "2026-12-24T08:30:00Z",
    }).detail,
    /^Until .*24 Dec.*:(00|30)$/,
  );
});
test("working hours are read in the workspace timezone", () => {
  const monday = new Date("2026-12-21T04:00:00Z"); // 09:30 in Kolkata
  assert.equal(inHours(defaultHours(), "Asia/Kolkata", monday), true);
  assert.equal(inHours(defaultHours(), "Not/AZone", monday), false);
  assert.equal(inHours(null, "UTC", monday), true);
});
