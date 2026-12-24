import test from "node:test";
import assert from "node:assert/strict";
import { screenFor } from "./screen.ts";

const at = (width, height = 900, touch = false) =>
  screenFor({ width, height, touch });

test("screen ranges", () => {
  assert.deepEqual(
    [320, 720, 721, 1000, 1001, 1279, 1280].map((width) => at(width)),
    ["phone", "phone", "tablet", "tablet", "laptop", "laptop", "desktop"],
  );
});

test("a short touch screen is a phone up to 1000 px wide", () => {
  assert.equal(at(844, 390, true), "phone"); // phone held sideways
  assert.equal(at(844, 390, false), "tablet"); // short desktop window
  assert.equal(at(1180, 400, true), "laptop"); // tablet with its keyboard open
  assert.equal(at(1000, 500, true), "phone");
  assert.equal(at(1000, 501, true), "tablet");
  assert.equal(at(1001, 500, true), "laptop");
});
