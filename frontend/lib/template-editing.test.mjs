import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buttonOfType,
  fieldFor,
  fieldFromLabel,
  guessKind,
  keepPlain,
  kindOf,
  kinds,
  linkFrom,
  linkParts,
  makeChanging,
  namedDefinition,
  pieces,
  renameField,
} from "./template-editing.ts";
import { templateChecks } from "./whatsapp-template-checks.ts";
import { contactNameFor } from "./whatsapp-templates.ts";

const change = (text, words, most = 20) => {
  const start = text.indexOf(words);
  return makeChanging(text, start, start + words.length, most);
};

test("selected words become a changing part and keep the words as example", () => {
  const made = change("Hi there, order #1042 is ready.", "#1042");
  assert.deepEqual(made, {
    text: "Hi there, order {{order_number}} is ready.",
    field: "order_number",
    example: "#1042",
    end: "Hi there, order {{order_number}}".length,
  });
  assert.equal(
    keepPlain(made.text, made.field, "$& costs $1"),
    "Hi there, order $& costs $1 is ready.",
  );
});

test("spaces and formatting marks around the words stay in the message", () => {
  assert.equal(
    change("Pay *₹1,200* now.", " *₹1,200* ").text,
    "Pay *{{amount}}* now.",
  );
});

test("words that cannot change say why", () => {
  const text = "Hi {{customer_name}}, see\nyou soon.";
  assert.match(makeChanging(text, 3, 3, 20).problem, /Select words/);
  assert.match(makeChanging(text, 2, 3, 20).problem, /Select words/);
  assert.match(makeChanging(text, 0, 8, 20).problem, /already changes/);
  assert.match(change(text, "see\nyou").problem, /one line/);
  assert.match(change(text, "soon", 1).problem, /title can have one/);
});

test("kinds are guessed from the words and the greeting before them", () => {
  assert.equal(guessKind("Priya", "Hi "), "name");
  assert.equal(guessKind("प्रिया", "नमस्ते "), "name");
  assert.equal(guessKind("₹2,450", "of "), "amount");
  assert.equal(guessKind("Tuesday at 10 am", "on "), "date");
  assert.equal(guessKind("30 December", "on "), "date");
  assert.equal(guessKind("ORD-1042", "order "), "order");
  assert.equal(guessKind("blue kurta", "the "), "other");
});

test("a second part of the same kind gets its own name", () => {
  for (const kind of Object.keys(kinds)) {
    const taken = [];
    for (let i = 0; i < 20; i++) {
      const field = fieldFor(kind, taken);
      assert.match(field, /^[a-z_]+$/);
      assert.ok(!taken.includes(field), field);
      taken.push(field);
    }
    assert.equal(kindOf(taken[0]), kind);
  }
  // A second name still fills itself in.
  assert.equal(
    contactNameFor(fieldFor("name", ["customer_name"]), "Mira"),
    "Mira",
  );
});

test("a name typed for the team becomes a field name", () => {
  assert.equal(fieldFromLabel(" Table number 4 ", []), "table_number");
  assert.equal(fieldFromLabel("Colour", ["colour"]), "colour_b");
  assert.equal(fieldFromLabel("मेज़", []), "");
});

test("a message splits into text and changing parts and joins back", () => {
  const text = "Hi {{customer_name}},\n{{1}}{{order_number}} {{Bad}} }}";
  assert.equal(
    pieces(text)
      .map((piece) => piece.text)
      .join(""),
    text,
  );
  assert.deepEqual(
    pieces(text).flatMap((piece) => piece.field ?? []),
    ["customer_name", "1", "order_number"],
  );
  assert.equal(
    renameField(text, "order_number", "amount").includes("{{amount}}"),
    true,
  );
});

test("a numbered draft becomes a named one with its examples", () => {
  const numbered = {
    name: "old",
    language: "en_US",
    category: "UTILITY",
    header: "For {{1}}",
    body: "Hi {{1}}, order {{2}} for {{1}} comes {{3}}.",
    footer: "",
    buttons: [],
    parameter_format: "POSITIONAL",
    examples: { 1: "Sam", 2: "#1042", 3: "Friday", "header:1": "Pune" },
  };
  const named = namedDefinition(numbered);
  assert.equal(named.header, "For {{detail}}");
  assert.equal(
    named.body,
    "Hi {{customer_name}}, order {{order_number}} for {{detail}} comes {{date}}.",
  );
  assert.deepEqual(named.examples, {
    "header:detail": "Pune",
    customer_name: "Sam",
    order_number: "#1042",
    detail: "Sam",
    date: "Friday",
  });
  assert.deepEqual(templateChecks(named), []);
  assert.equal(namedDefinition(named), named);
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
