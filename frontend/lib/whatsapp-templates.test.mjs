import assert from "node:assert/strict";
import { test } from "node:test";
import {
  contactNameFor,
  templateMatches,
  templateText,
  templateValue,
  validTemplateValue,
} from "./whatsapp-templates.ts";

test("template preview replaces named and positional placeholders once", () => {
  assert.equal(
    templateText("Hi {{customer_name}}, order {{1}} is ready.", {
      customer_name: "Taylor {{1}}",
      1: "ORD-1042",
    }),
    "Hi Taylor {{1}}, order ORD-1042 is ready.",
  );
  assert.equal(
    templateText("Hi {{constructor}}, ref {{__proto__}}.", {}),
    "Hi {{constructor}}, ref {{__proto__}}.",
  );
  assert.equal(
    templateValue({ ["__proto__"]: "actual value" }, "__proto__"),
    "actual value",
  );
});

test("template search accepts a technical name, readable name, and message text", () => {
  const template = {
    name: "order_update",
    body: "Your parcel is ready",
    footer: "Relay pickup desk",
  };
  assert.equal(templateMatches(template, "order_update"), true);
  assert.equal(templateMatches(template, " Order Update "), true);
  assert.equal(templateMatches(template, "parcel"), true);
  assert.equal(templateMatches(template, "pickup desk"), true);
  assert.equal(templateMatches(template, "appointment"), false);
});

test("template values match the server limits and suggest names only for matching fields", () => {
  for (const value of [
    undefined,
    "  ",
    "name\nsecond line",
    "name\tvalue",
    "🐈".repeat(257),
  ]) {
    assert.equal(validTemplateValue(value), false);
  }
  assert.equal(validTemplateValue("🐈".repeat(256)), true);
  assert.equal(contactNameFor("customer_name", "Priya Rao"), "Priya Rao");
  assert.equal(contactNameFor("first_name", "Priya Rao"), "Priya");
  assert.equal(contactNameFor("order_number", "Priya Rao"), "");
});
