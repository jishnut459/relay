import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buttonOfType,
  chosenWords,
  formatOf,
  linkFrom,
  linkParts,
  nextVariable,
  tidy,
  tidyCaret,
} from "./template-editing.ts";

test("the text says whether a template uses numbers or names", () => {
  assert.equal(formatOf({ header: "", body: "Hi {{1}}." }), "POSITIONAL");
  assert.equal(formatOf({ header: "For {{1}}", body: "Hi." }), "POSITIONAL");
  assert.equal(formatOf({ header: "", body: "Hi {{name}}." }), "NAMED");
  assert.equal(formatOf({ header: "", body: "Hi." }), "NAMED");
});

test("a new variable follows the ones in use", () => {
  const next = (body, header = "", part = "body") =>
    nextVariable({ header, body }, part);
  assert.equal(next(""), "1");
  assert.equal(next("Hi {{1}}, {{2}}"), "3");
  assert.equal(next("Hi {{1}}", "", "header"), "1");
  assert.equal(next("Hi {{name}}"), "variable");
  assert.equal(next("Hi {{variable}}"), "variable_b");
  assert.equal(next("Hi", "For {{city}}"), "variable");
});

test("numbers close up in reading order and keep their samples", () => {
  const before = {
    header: "For {{2}}",
    body: "Hi {{3}}, {{1}} and {{3}} again.",
    examples: { 1: "one", 2: "gone", 3: "three", "header:2": "Pune" },
  };
  const after = tidy(before);
  assert.equal(after.header, "For {{1}}");
  assert.equal(after.body, "Hi {{1}}, {{2}} and {{1}} again.");
  assert.equal(after.examples[1], "three");
  assert.equal(after.examples[2], "one");
  assert.equal(after.examples["header:1"], "Pune");
  assert.equal(tidy(after), after);
  const twelve = Array.from({ length: 12 }, (_, i) => `{{${i + 2}}}`).join(" ");
  // The caret stays between the same words when a token gets shorter.
  assert.equal(tidyCaret(`${twelve} end`, twelve.length), twelve.length - 1);
  const named = { header: "", body: "Hi {{b}} {{a}}", examples: {} };
  assert.equal(tidy(named), named);
  const mixed = { header: "", body: "Hi {{2}} {{a}}", examples: {} };
  assert.equal(tidy(mixed), mixed);
});

test("spaces around chosen words stay outside", () => {
  assert.deepEqual(chosenWords("Hi Priya now", 2, 9), {
    start: 3,
    end: 8,
    words: "Priya",
  });
  assert.equal(chosenWords("Hi", 1, 1).words, "");
});

test("a link keeps its changing ending apart", () => {
  for (const url of ["", "https://a.test/o", "https://a.test/{{1}}"]) {
    const { link, changes } = linkParts(url);
    assert.ok(!link.includes("{{"));
    assert.equal(linkFrom(link, changes), url);
  }
  assert.deepEqual(
    buttonOfType(
      { type: "URL", text: "Track", url: "https://a.test" },
      "QUICK_REPLY",
    ),
    { type: "QUICK_REPLY", text: "Track" },
  );
});
