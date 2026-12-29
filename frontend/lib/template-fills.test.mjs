import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptFills,
  closeTemplate,
  editFill,
  fillKey,
  fillState,
  groupChoices,
  lastWrote,
  matchingChoices,
  oneLine,
  openTemplate,
  startFill,
  suggestedChoices,
  templateChoices,
  templateMessage,
  unsettledKey,
} from "./template-fills.ts";

const template = (over = {}) => ({
  name: "order_shipped",
  language: "en_US",
  header: "",
  header_parameter: "",
  body: "Hi {{customer_name}}, order {{order_number}} is on its way.",
  footer: "",
  buttons: [],
  parameters: ["customer_name", "order_number"],
  parameter_format: "NAMED",
  category: "UTILITY",
  version: "v1",
  simulated: true,
  ...over,
});
const opened = (t = template()) => openTemplate({}, "priya", t, "Priya Rao");
const fillOf = (all, id = "priya", version = "v1") => all[id].fills[version];

test("the customer's name fills itself in and other gaps stay empty", () => {
  const t = template({ header: "For {{name}}", header_parameter: "name" });
  const fill = fillOf(opened(t));
  assert.deepEqual(fill.values, { customer_name: "Priya Rao" });
  assert.deepEqual(fill.extra, { header: "Priya Rao" });
  assert.equal(fillState(t, fill).ready, false);
  assert.deepEqual(fillOf(openTemplate({}, "x", t, ""), "x"), {
    values: {},
    extra: {},
  });
});

test("values never carry over to another customer", () => {
  let all = editFill(opened(), "priya", "v1", {
    values: { order_number: "A-1" },
  });
  all = openTemplate(all, "rahul", template(), "Rahul");
  assert.deepEqual(fillOf(all, "rahul").values, { customer_name: "Rahul" });
  assert.equal(fillOf(all).values.order_number, "A-1");
  assert.equal(editFill(all, "meera", "v1", { media: "m" }), all);
});

test("closing keeps what was typed for the same template", () => {
  const t = template();
  let all = editFill(opened(), "priya", "v1", {
    values: { customer_name: "Pri", order_number: "A-1" },
  });
  all = closeTemplate(all, "priya");
  assert.equal(all.priya.open, undefined);
  assert.equal(closeTemplate(all, "priya"), all);
  all = openTemplate(all, "priya", t, "Priya Rao");
  assert.deepEqual(fillOf(all).values, {
    customer_name: "Pri",
    order_number: "A-1",
  });
});

test("a location starts at the usual place and needs a right position", () => {
  const usual_place = {
    "location.name": "Relay Bakes",
    "location.address": "MG Road",
    "location.position": "9.9312, 76.2673",
  };
  const t = template({ header_format: "LOCATION", usual_place });
  let all = editFill(opened(t), "priya", "v1", {
    values: { order_number: "A-1" },
  });
  assert.deepEqual(fillOf(all).extra, usual_place);
  assert.deepEqual(fillState(t, fillOf(all)), { ready: true, problem: "" });
  all = editFill(all, "priya", "v1", {
    extra: { "location.position": "near the park" },
  });
  assert.equal(fillState(t, fillOf(all)).ready, false);
  assert.match(fillState(t, fillOf(all)).problem, /map position/);
  all = editFill(all, "priya", "v1", { extra: { "location.position": "" } });
  assert.deepEqual(fillState(t, fillOf(all)), { ready: false, problem: "" });
  // Only a new chat starts from it again.
  assert.equal(t.usual_place, usual_place);
});

test("send waits for every gap, including the file, link and coupon", () => {
  const t = template({
    header_format: "IMAGE",
    buttons: [
      { type: "URL", text: "Track", url: "https://x.test/{{1}}" },
      { type: "COPY_CODE" },
    ],
  });
  let all = opened(t);
  const steps = [
    { values: { order_number: "A-1" } },
    { media: "file" },
    { extra: { "button.0": "A-1" } },
  ];
  for (const step of steps) {
    all = editFill(all, "priya", "v1", step);
    assert.equal(fillState(t, fillOf(all)).ready, false);
  }
  all = editFill(all, "priya", "v1", { extra: { "button.1": "SAVE" } });
  assert.deepEqual(fillState(t, fillOf(all)), { ready: true, problem: "" });
  const long = editFill(all, "priya", "v1", {
    extra: { "button.1": "X".repeat(21) },
  });
  assert.match(fillState(t, fillOf(long)).problem, /too long/);
  const blank = editFill(all, "priya", "v1", { values: { order_number: " " } });
  assert.deepEqual(fillState(t, fillOf(blank)), { ready: false, problem: "" });
  assert.equal(oneLine("a\r\nb\tc"), "a b c");
});

test("a retry repeats the key only while nothing changed", () => {
  let all = editFill(opened(), "priya", "v1", {
    values: { order_number: "A-1" },
  });
  const key = fillKey(fillOf(all));
  all = startFill(all, "priya", "v1", key);
  assert.equal(fillKey(fillOf(all)), key);
  assert.equal(unsettledKey(fillOf(all)), undefined);
  const edited = editFill(all, "priya", "v1", {
    values: { order_number: "A-2" },
  });
  assert.notEqual(fillKey(fillOf(edited)), key);
  assert.equal(unsettledKey(fillOf(edited)), key);

  assert.equal(acceptFills(all, "priya", ["other", null]), all);
  assert.deepEqual(acceptFills(all, "priya", [key]).priya, { fills: {} });
  const kept = acceptFills(edited, "priya", [key]);
  assert.equal(fillOf(kept).values.order_number, "A-2");
  assert.equal(fillOf(kept).sending, undefined);
  assert.ok(kept.priya.open);
});

test("numbered templates send their values in order", () => {
  const fill = { values: { 2: "b", 1: "a" }, extra: {} };
  const numbered = template({
    parameter_format: "POSITIONAL",
    parameters: ["1", "2"],
  });
  assert.deepEqual(templateMessage(numbered, fill).template_values, ["a", "b"]);
  assert.equal(
    templateMessage(template(), fill).template_named_values,
    fill.values,
  );
});

test("names are plain, grouped by purpose and suggested by use", () => {
  const choices = templateChoices([
    template({ version: "1", uses: 0 }),
    template({ version: "2", uses: 4, language: "hi" }),
    template({ version: "3", name: "payment_due", purpose: "payments" }),
    template({ version: "4", name: "sale", uses: 9 }),
  ]);
  assert.deepEqual(
    choices.map(({ title, language }) => [title, language]),
    [
      ["Order shipped", "English (US)"],
      ["Order shipped", "Hindi"],
      ["Payment due", ""],
      ["Sale", ""],
    ],
  );
  assert.deepEqual(
    groupChoices(choices).map((g) => [g.label, g.choices.length]),
    [
      ["Payments", 1],
      ["Other", 3],
    ],
  );
  const versions = (list) => list.map(({ template }) => template.version);
  assert.deepEqual(versions(suggestedChoices(choices)), ["4", "2", "1"]);
  const unused = choices.map((c) => ({
    ...c,
    template: { ...c.template, uses: 0 },
  }));
  assert.deepEqual(versions(suggestedChoices(unused)), ["1", "2", "3"]);
  assert.deepEqual(versions(matchingChoices(choices, "payment due")), ["3"]);
});

test("the last message is described in hours, then days", () => {
  const now = Date.parse("2026-01-10T12:00:00Z");
  assert.equal(lastWrote("2026-01-09T11:00:00Z", now), "25 hours ago");
  assert.equal(lastWrote("2026-01-08T11:00:00Z", now), "2 days ago");
});
