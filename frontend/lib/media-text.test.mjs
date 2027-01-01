import assert from "node:assert/strict";
import test from "node:test";
import {
  caption,
  fileKind,
  fileSize,
  playTime,
  previewText,
} from "./media-text.ts";

test("a file without a caption shows no placeholder", () => {
  assert.equal(caption("[image message]"), "");
  assert.equal(previewText("[image message]"), "Photo");
  assert.equal(previewText("[document message]"), "Document");
  assert.equal(previewText("[voice message]"), "Voice message");
  assert.equal(previewText("[location message]"), "Location");
  assert.equal(previewText("[contacts message]"), "Contact");
});

test("words from the customer stay as they are", () => {
  for (const body of ["Look [image message]", "[order message]", "Hello", ""]) {
    assert.equal(caption(body), body);
    assert.equal(previewText(body), body);
  }
});

test("a document shows its kind and size", () => {
  assert.equal(fileKind("Prices.XLSX", "application/pdf"), "XLSX");
  assert.equal(fileKind("", "application/pdf"), "PDF");
  assert.equal(fileKind(undefined, "application/msword"), "FILE");
  assert.equal(fileSize(30), "1 KB");
  assert.equal(fileSize(240 * 1024), "240 KB");
  assert.equal(fileSize(1024 * 1024 - 1), "1 MB");
  assert.equal(fileSize(2.46 * 1024 * 1024), "2.5 MB");
});

test("a recording shows minutes and seconds", () => {
  assert.equal(playTime(0), "0:00");
  assert.equal(playTime(7.9), "0:07");
  assert.equal(playTime(84), "1:24");
  // Some recordings do not say how long they are.
  assert.equal(playTime(Infinity), "");
  assert.equal(playTime(NaN), "");
});
