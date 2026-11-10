import test from "node:test";
import assert from "node:assert/strict";
import { normalizePageLimit } from "./pagination.mjs";

test("uses the default for invalid limits", () => {
  assert.equal(normalizePageLimit(0), 25);
  assert.equal(normalizePageLimit(-1), 25);
  assert.equal(normalizePageLimit(1.5), 25);
});

test("caps excessively large limits", () => {
  assert.equal(normalizePageLimit(50), 50);
  assert.equal(normalizePageLimit(101), 100);
});
