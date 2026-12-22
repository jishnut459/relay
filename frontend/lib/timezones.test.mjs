import test from "node:test";
import assert from "node:assert/strict";
import { defaultZone, zoneOptions } from "./timezones.ts";

const values = (options) => options.map((option) => option.value);

test("the saved zone wins, then the browser zone, then UTC", () => {
  assert.equal(defaultZone("Asia/Calcutta", "Europe/Paris"), "Asia/Calcutta");
  assert.equal(defaultZone("", "Europe/Paris"), "Europe/Paris");
  assert.equal(defaultZone(undefined, undefined), "UTC");
  assert.equal(defaultZone(undefined, "Etc/Unknown"), "UTC");
});

test("a saved zone the browser does not list stays selectable, once", () => {
  const options = zoneOptions("Asia/Kolkata", ["Asia/Calcutta"]);
  assert.deepEqual(values(options).sort(), [
    "Asia/Calcutta",
    "Asia/Kolkata",
    "UTC",
  ]);
  assert.equal(zoneOptions("UTC", ["UTC"]).length, 1);
});

test("labels show the city, offset and identifier", () => {
  const [kolkata] = zoneOptions("Asia/Calcutta", []).filter(
    (option) => option.value === "Asia/Calcutta",
  );
  assert.equal(kolkata.label, "Kolkata (UTC+05:30) · Asia/Calcutta");
  const [york] = zoneOptions("America/New_York", []).filter(
    (option) => option.value === "America/New_York",
  );
  assert.match(york.label, /^New York \(UTC-0[45]:00\) · America\/New_York$/);
});

test("an unreadable saved value is kept without crashing", () => {
  assert.ok(values(zoneOptions("Not/AZone", [])).includes("Not/AZone"));
});
