import test from "node:test";
import assert from "node:assert/strict";
import {
  clock12,
  timeOptions,
  defaultHours,
  describeHours,
  describeStatus,
  inHours,
  nextShiftText,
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

test("time options are half hours and keep an off-step saved time", () => {
  assert.equal(timeOptions(540).length, 48);
  assert.equal(timeOptions(540)[0], 0);
  assert.equal(timeOptions(540).at(-1), 1410);
  assert.deepEqual(timeOptions(555).slice(18, 21), [540, 555, 570]);
  assert.equal(clock12(0), "12:00 AM");
  assert.equal(clock12(720), "12:00 PM");
  assert.equal(clock12(1080), "6:00 PM");
});

test("the next shift is named in the workspace timezone", () => {
  // Wednesday 2026-12-23 10:00 UTC, which is 15:30 in Kolkata.
  const now = new Date("2026-12-23T10:00:00Z");
  const hours = defaultHours();
  assert.match(nextShiftText(hours, "UTC", now), /^Thu,? 24 Dec, 9:00 AM$/);
  assert.match(
    nextShiftText([{ day: 3, start: 960, end: 1200 }], "Asia/Kolkata", now),
    /^Wed,? 23 Dec, 4:00 PM$/,
  );
  // Only a shift that already started today: a week later.
  assert.match(
    nextShiftText([{ day: 3, start: 540, end: 1080 }], "UTC", now),
    /^Wed,? 30 Dec, 9:00 AM$/,
  );
  assert.equal(nextShiftText(null, "UTC", now), null);
  assert.equal(nextShiftText([], "UTC", now), null);
});
