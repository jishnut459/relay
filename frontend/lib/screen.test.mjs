import test from "node:test";
import assert from "node:assert/strict";
import { screenFor } from "./screen.ts";

/**
 * Evaluates the media queries for a window the way a browser does. `shortSide`
 * is the device's shorter side, for windows that a keyboard has shrunk.
 */
const at = (
  width,
  height = 900,
  touch = false,
  shortSide = Math.min(width, height),
) =>
  screenFor(
    (query) =>
      query.split(", ").some((option) =>
        option.split(" and ").every((condition) => {
          if (condition === "(pointer: coarse)") return touch;
          const [, limit, side, px] = condition.match(
            /^\((min|max)-(width|height): (\d+)px\)$/,
          );
          const size = side === "width" ? width : height;
          return limit === "min" ? size >= +px : size <= +px;
        }),
      ),
    shortSide,
  );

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

test("a keyboard does not turn a tablet into a phone", () => {
  assert.equal(at(960, 320, true, 600), "tablet");
  assert.equal(at(960, 320, true, 501), "tablet");
  assert.equal(at(960, 320, true, 500), "phone");
  assert.equal(at(844, 200, true, 390), "phone"); // its own keyboard open
  assert.equal(at(700, 320, true, 600), "phone"); // narrow at any height
});
