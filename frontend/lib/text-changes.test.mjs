import test from "node:test";
import assert from "node:assert/strict";
import { partText, textChanges } from "./text-changes.ts";

const changes = (before, after) =>
  textChanges(before, after)
    .filter((part) => part.change)
    .map((part) => [part.text.trim(), part.change.to.trim()]);
const pairs = [
  ["whay you want?", "What do you want?"],
  ["Hi Asha,\n\nyour parcel are here.", "Hi Asha,\n\nYour parcel is here."],
  ["Sorry for the the delay.", "Sorry for the delay."],
  ["", "Hello"],
  ["Same text.", "Same text."],
];

test("using every change gives the correction, and none gives the original", () => {
  for (const [before, after] of pairs) {
    const parts = textChanges(before, after);
    assert.equal(parts.map(partText).join(""), after);
    assert.equal(parts.map((part) => part.text).join(""), before);
  }
});

test("only the changed words are marked", () => {
  assert.deepEqual(
    changes("Your package are ready.", "Your package is ready."),
    [["are", "is"]],
  );
  assert.deepEqual(changes("whay you want?", "What do you want?"), [
    ["whay", "What do"],
  ]);
  assert.deepEqual(changes("Same text.", "Same text."), []);
});

test("neighbouring changes are marked together", () => {
  assert.deepEqual(
    changes("We has recived you payment.", "We have received your payment."),
    [["has recived you", "have received your"]],
  );
});
