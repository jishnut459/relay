import assert from "node:assert/strict";
import test from "node:test";
import { caption, previewText } from "./media-text.ts";

test("a file without a caption shows no placeholder", () => {
  assert.equal(caption("[image message]"), "");
  assert.equal(previewText("[image message]"), "Photo");
  assert.equal(previewText("[document message]"), "Document");
});

test("words from the customer stay as they are", () => {
  for (const body of [
    "Look [image message]",
    "[contacts message]",
    "Hello",
    "",
  ]) {
    assert.equal(caption(body), body);
    assert.equal(previewText(body), body);
  }
});
