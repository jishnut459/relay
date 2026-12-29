import { headerFileProblem } from "./whatsapp-template-files.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  desktopHidden,
  orderButtons,
  templateChecks,
  phoneNumber,
  templateName,
} from "./whatsapp-template-checks.ts";
import {
  starterDefinition,
  starterGroups,
  starters,
} from "./whatsapp-template-starters.ts";

const base = {
  name: "order_update",
  language: "en_US",
  category: "UTILITY",
  header: "",
  body: "Hello {{customer_name}}, ready.",
  footer: "",
  buttons: [],
  parameter_format: "NAMED",
  examples: { customer_name: "Sam" },
};
const reply = (text) => ({ type: "QUICK_REPLY", text });
const link = (url, example = "") => ({
  type: "URL",
  text: "Track",
  url,
  example,
});
const phone = {
  type: "PHONE_NUMBER",
  text: "Call",
  phone_number: "+919800000000",
};
const coupon = (example) => ({ type: "COPY_CODE", example });
const found = (change, level = "error") =>
  templateChecks({ ...base, ...change }).filter((c) => c.level === level);

test("a complete definition has no findings", () => {
  assert.deepEqual(templateChecks(base), []);
  assert.deepEqual(
    templateChecks({
      ...base,
      category: "MARKETING",
      header: "News for {{city}}",
      footer: "Bye",
      examples: { ...base.examples, "header:city": "Pune" },
      buttons: [
        reply("Yes"),
        link("https://e.test/{{1}}", "a"),
        phone,
        coupon("SAVE20"),
      ],
    }),
    [],
  );
});

test("each blocking rule reports an error", () => {
  const marketing = (...buttons) => ({ category: "MARKETING", buttons });
  const cases = {
    "empty name": { name: "" },
    "bad name": { name: "Order Update" },
    "no language": { language: "" },
    "empty body": { body: " " },
    "long body": { body: "x".repeat(1025) },
    "starts with variable": { body: "{{customer_name}} hello." },
    "ends with variable": { body: "Hello {{customer_name}}" },
    "broken variable": { body: "Hello {{oops, ready." },
    "repeated variable": { body: "A {{customer_name}} b {{customer_name}} c." },
    "missing sample": { examples: {} },
    "long header": { header: "x".repeat(61) },
    "two header variables": {
      header: "{{a}} {{b}}",
      examples: { ...base.examples, "header:a": "1", "header:b": "2" },
    },
    "missing header sample": { header: "For {{city}}" },
    "long footer": { footer: "x".repeat(61) },
    "footer variable": { footer: "{{a}}" },
    "eleven buttons": marketing(
      ...Array.from({ length: 11 }, (_, i) => reply(`${i}`)),
    ),
    "three links": marketing(
      link("https://a.test"),
      link("https://b.test"),
      link("https://c.test"),
    ),
    "two phones": marketing(phone, phone),
    "two coupons": marketing(coupon("a"), coupon("b")),
    "coupon on utility": { buttons: [coupon("a")] },
    "empty label": marketing(reply("")),
    "long label": marketing(reply("x".repeat(41))),
    "repeated reply": marketing(reply("a"), reply("a")),
    "location with a wrong position": {
      header_format: "LOCATION",
      usual_place: { "location.position": "Kochi" },
    },
    "http link": marketing(link("http://e.test")),
    "variable inside link": marketing(link("https://e.test/{{1}}/x", "a")),
    "link sample": marketing(link("https://e.test/{{1}}")),
    "bad phone": marketing({
      type: "PHONE_NUMBER",
      text: "Call",
      phone_number: "abc",
    }),
    "long coupon": marketing(coupon("x".repeat(21))),
  };
  for (const [name, change] of Object.entries(cases))
    assert.ok(found(change).length > 0, name);
});

test("promotional words warn only for Utility", () => {
  for (const word of ["offer", "sale", "discount", "20% off"]) {
    const body = `Our ${word} is here today.`;
    assert.equal(found({ body, examples: {} }, "warning").length, 1, word);
    assert.equal(
      found({ body, examples: {}, category: "MARKETING" }, "warning").length,
      0,
      word,
    );
  }
  assert.equal(
    found({ body: "Salesforce synced today.", examples: {} }, "warning").length,
    0,
  );
});

test("quick replies are kept together and crowded buttons are flagged", () => {
  const mixed = [link("https://a.test"), reply("A"), phone, reply("B")];
  assert.deepEqual(
    orderButtons(mixed).map((b) => b.type),
    ["QUICK_REPLY", "QUICK_REPLY", "URL", "PHONE_NUMBER"],
  );
  assert.equal(desktopHidden([reply("A"), reply("B"), reply("C")]), false);
  assert.equal(desktopHidden([link("https://a.test"), phone]), false);
  assert.equal(desktopHidden([reply("A"), phone]), true);
  assert.equal(desktopHidden([1, 2, 3, 4].map((i) => reply(`${i}`))), true);
});

test("every starter only lacks its picture and link", () => {
  const groups = new Set();
  for (const starter of starters) {
    groups.add(starter.group);
    for (const files of [true, false]) {
      const definition = { ...base, ...starterDefinition(starter, files) };
      if (!files) assert.equal(definition.header_format, undefined);
      if (definition.header_format) definition.header_media_id = "sample";
      definition.buttons = definition.buttons.map((button) =>
        button.type === "URL" ? { ...button, url: "https://a.test" } : button,
      );
      assert.deepEqual(templateChecks(definition), [], starter.label);
    }
  }
  assert.deepEqual([...groups], [...starterGroups]);
  assert.equal(new Set(starters.map((s) => s.label)).size, starters.length);
});

const messages = (change) =>
  found(change).map(({ field, message }) => [field, message]);

test("numbers or names are both fine, but not mixed", () => {
  const numbered = {
    body: "Hi {{1}}, order {{2}} is ready.",
    examples: { 1: "a", 2: "b" },
  };
  assert.deepEqual(found(numbered), []);
  assert.deepEqual(
    messages({
      body: "Hi {{1}} and {{name}} here.",
      examples: { 1: "a", name: "b" },
    }),
    [["body", "Use only numbers or only names in one template, not both."]],
  );
  // The header counts too, and the message is where the names are.
  assert.deepEqual(
    messages({
      header: "For {{1}}",
      examples: { "header:1": "x", customer_name: "Sam" },
    }),
    [["body", "Use only numbers or only names in one template, not both."]],
  );
  assert.ok(found({ body: "Hi {{2}} there.", examples: { 2: "b" } }).length);
});

test("a message can have as many variables as fit", () => {
  const numbers = Array.from({ length: 101 }, (_, i) => String(i + 1));
  const body = `Values ${numbers.map((n) => `{{${n}}}`).join(" ")} end.`;
  assert.ok(body.length < 1024);
  const examples = Object.fromEntries(numbers.map((n) => [n, "x"]));
  assert.deepEqual(found({ body, examples }), []);
  assert.deepEqual(messages({ body, examples: { ...examples, 101: "" } }), [
    ["sample.101", "Add a sample for {{101}}."],
  ]);
});

test("every problem is reported under its own field", () => {
  assert.deepEqual(
    messages({
      name: "",
      body: "{{a}} and {{b}}",
      header: "For {{c}}",
      examples: {},
    }),
    [
      ["name", "Enter a template name."],
      ["body", "The body can’t start with a variable. Add a word before it."],
      [
        "body",
        "The body can’t end with a variable. Add a word or a full stop after it.",
      ],
      ["sample.header:c", "Add a sample for {{c}}."],
      ["sample.a", "Add a sample for {{a}}."],
      ["sample.b", "Add a sample for {{b}}."],
    ],
  );
  for (const [body, message] of [
    ["Hi {{order total}} now.", /spaces/],
    ["Hi {{Name}} now.", /small letters/],
    ["Hi {{name now.", /not closed/],
  ])
    assert.match(messages({ body })[0][1], message);
  assert.deepEqual(
    found({ buttons: [reply("Yes"), link("")] }).map((c) => c.field),
    ["button.1.url"],
  );
});

test("headers take no emoji or formatting and footers no emoji", () => {
  for (const change of [
    { header: "Big news 🎉" },
    { header: "*Sale*" },
    { header: "a_b" },
    { footer: "Thanks ✨" },
  ])
    assert.ok(found(change).length > 0, JSON.stringify(change));
  assert.deepEqual(found({ header: "Pay ₹200 – today" }), []);
  assert.deepEqual(
    found({
      header: "For {{first_name}}",
      examples: { ...base.examples, "header:first_name": "Sam" },
    }),
    [],
  );
});

test("a file header needs a sample and no header text", () => {
  for (const header_format of ["IMAGE", "VIDEO", "DOCUMENT"]) {
    assert.ok(found({ header_format }).length > 0, header_format);
    assert.deepEqual(found({ header_format, header_media_id: "abc" }), []);
  }
});

test("a location header needs no sample, and takes a right position", () => {
  const at = (position) =>
    messages({
      header_format: "LOCATION",
      usual_place: { "location.position": position },
    }).map(([field]) => field);
  assert.deepEqual(messages({ header_format: "LOCATION" }), []);
  for (const right of ["", "9.9312, 76.2673", "-90,180"])
    assert.deepEqual(at(right), [], right);
  for (const wrong of ["Kochi", "91, 0", "0, 181", "9.93", "1, 2, 3"])
    assert.deepEqual(at(wrong), ["location.position"], wrong);
});

test("a wrong or oversized header file is refused before upload", () => {
  const file = (type, size) => ({ type, size });
  assert.equal(headerFileProblem("IMAGE", file("image/png", 5 << 20)), "");
  assert.equal(headerFileProblem("VIDEO", file("video/mp4", 16 << 20)), "");
  assert.match(
    headerFileProblem("IMAGE", file("image/png", (5 << 20) + 1)),
    /up to 5 MB/,
  );
  assert.match(
    headerFileProblem("VIDEO", file("video/mp4", 40 << 20)),
    /up to 16 MB/,
  );
  assert.match(headerFileProblem("VIDEO", file("video/quicktime", 10)), /MP4/);
});

test("a phone number may be written with spaces and punctuation", () => {
  assert.equal(phoneNumber("+91 (980) 000-1234"), "+919800001234");
  const problems = templateChecks({
    name: "call_us",
    language: "en_US",
    category: "UTILITY",
    header: "",
    body: "Call us.",
    footer: "",
    buttons: [
      { type: "PHONE_NUMBER", text: "Call", phone_number: "+91 98000 01234" },
    ],
    parameter_format: "NAMED",
    examples: {},
  }).map((check) => check.message);
  assert.deepEqual(problems, []);
});

test("a typed template name becomes a valid one", () => {
  assert.equal(templateName("Order Ready"), "order_ready");
  assert.equal(templateName("order_"), "order_");
  assert.equal(templateName("Ready-5!"), "ready_5_");
});
