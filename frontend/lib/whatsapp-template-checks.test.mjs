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
  firstTicks,
  starterDefinition,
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

test("every starter passes the checks with any set of ticks", () => {
  const groups = {};
  for (const starter of starters) {
    groups[starter.group] = (groups[starter.group] ?? 0) + 1;
    const keys = starter.ticks.map((tick) => tick.key);
    assert.equal(new Set(keys).size, keys.length, starter.label);
    for (let set = 0; set < 2 ** keys.length; set++) {
      const chosen = keys.filter((_, i) => set & (1 << i));
      const definition = {
        ...base,
        ...starterDefinition(starter, chosen),
      };
      // What the owner still has to add is all that may be missing.
      if (definition.header_format) definition.header_media_id = "sample";
      definition.buttons = definition.buttons.map((button) =>
        button.type === "URL" ? { ...button, url: "https://a.test" } : button,
      );
      const label = `${starter.label}: ${chosen}`;
      assert.deepEqual(templateChecks(definition), [], label);
      assert.doesNotMatch(definition.body, / {2}|undefined| \./, label);
    }
    const first = {
      ...base,
      ...starterDefinition(starter, firstTicks(starter)),
    };
    assert.deepEqual(templateChecks(first), [], `${starter.label} as offered`);
    if (["Offers", "Festivals"].includes(starter.group))
      assert.equal(first.category, "MARKETING", starter.label);
  }
  assert.deepEqual(Object.keys(groups).sort(), [
    "Appointments",
    "Feedback",
    "Festivals",
    "Offers",
    "Orders",
    "Payments",
  ]);
  assert.ok(Object.values(groups).every((count) => count >= 2));
  assert.equal(new Set(starters.map((s) => s.label)).size, starters.length);
});

test("variables must match the template's format", () => {
  const numbered = {
    body: "Hi {{1}}, order {{2}} is ready.",
    examples: { 1: "a", 2: "b" },
  };
  assert.ok(found(numbered).length > 0);
  assert.deepEqual(found({ ...numbered, parameter_format: "POSITIONAL" }), []);
  const positional = { parameter_format: "POSITIONAL", body: "Hi there." };
  assert.ok(found({ ...positional, body: "Hi {{name}} there." }).length > 0);
  assert.ok(
    found({ ...positional, body: "Hi {{2}} there.", examples: { 2: "b" } })
      .length > 0,
  );
  assert.ok(
    found({
      header: "For {{1}}",
      examples: { ...base.examples, "header:1": "x" },
    }).length > 0,
  );
  assert.deepEqual(
    found({
      ...positional,
      header: "For {{1}}",
      examples: { "header:1": "x" },
    }),
    [],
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
  const messages = templateChecks({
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
  assert.deepEqual(messages, []);
});

test("a typed template name becomes a valid one", () => {
  assert.equal(templateName("Order Ready-Test!"), "order_ready_test");
  assert.equal(templateName(" Order – shipped_ "), "order_shipped");
  assert.equal(templateName("Café menu"), "cafe_menu");
  assert.equal(templateName("ऑर्डर 5"), "");
});
