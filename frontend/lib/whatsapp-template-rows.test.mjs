import assert from "node:assert/strict";
import { test } from "node:test";
import {
  entryKey,
  filterRows,
  groupRows,
  hasCustomerName,
  plainName,
  primaryAction,
  purposes,
  rejectionText,
  selectionFor,
  shownEntry,
  statusCounts,
  statusKind,
  statusText,
  templateRows,
  valuesFor,
} from "./whatsapp-template-rows.ts";
import { starterDefinition, starters } from "./whatsapp-template-starters.ts";

let ids = 0;
const entry = (overrides = {}) => ({
  id: `id-${++ids}`,
  name: "order_update",
  language: "en_US",
  header: "",
  header_parameter: "",
  body: "Hello there.",
  footer: "",
  buttons: [],
  parameters: [],
  parameter_format: "NAMED",
  category: "UTILITY",
  version: "",
  simulated: true,
  status: "APPROVED",
  editable: false,
  can_retry: false,
  ...overrides,
});
const names = (rows) => rows.map((row) => row.name);

test("names read as plain words", () => {
  assert.equal(plainName("order_shipped"), "Order shipped");
  assert.equal(plainName(""), "Untitled draft");
});

test("languages of one template share a row", () => {
  const rows = templateRows([entry(), entry({ language: "en_GB" })]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].entries.length, 2);
});

test("a repeated language and unnamed drafts get their own rows", () => {
  const rows = templateRows([
    entry(),
    entry(),
    entry({ name: "", language: "en_US" }),
    entry({ name: "", language: "hi" }),
  ]);
  assert.equal(rows.length, 4);
  assert.equal(new Set(rows.map((row) => row.key)).size, 4);
});

test("entries without an id are told apart by name and language", () => {
  const [first, second] = [entry({ id: "" }), entry({ id: "", name: "b" })];
  assert.notEqual(entryKey(first), entryKey(second));
});

test("the entry that needs attention leads its row", () => {
  const hindi = entry({ language: "hi", status: "REJECTED" });
  const rows = templateRows([entry(), hindi]);
  assert.equal(rows[0].lead, hindi);
  assert.deepEqual(statusCounts(rows), {
    "": 1,
    approved: 1,
    rejected: 1,
    review: 0,
    draft: 0,
  });
  const order = ["REJECTED", "DRAFT", "PENDING", "PAUSED", "APPROVED"];
  for (let i = 1; i < order.length; i++) {
    const [row] = templateRows([
      entry({ status: order[i], language: "hi" }),
      entry({ status: order[i - 1] }),
    ]);
    assert.equal(row.lead.status, order[i - 1]);
  }
});

test("statuses fall into the filters", () => {
  for (const status of ["PENDING", "IN_APPEAL", "SUBMISSION_UNCONFIRMED"])
    assert.equal(statusKind(status), "review");
  assert.equal(statusKind("PAUSED"), "other");
  assert.equal(statusKind("DRAFT"), "draft");
});

test("rows are grouped by purpose with the rest under Other", () => {
  const groups = groupRows(
    templateRows([
      entry({ name: "from_meta" }),
      entry({ name: "sale", purpose: "offers" }),
      entry({ name: "shipped" }),
      entry({ name: "shipped", language: "hi", purpose: "orders" }),
    ]),
  );
  assert.deepEqual(
    groups.map((group) => [group.label, names(group.rows)]),
    [
      ["Orders", ["shipped"]],
      ["Offers", ["sale"]],
      ["Other", ["from_meta"]],
    ],
  );
});

test("search covers names and the message in every language", () => {
  const rows = templateRows([
    entry({ name: "order_shipped" }),
    entry({ name: "order_shipped", language: "hi", body: "नमस्ते" }),
    entry({ name: "sale", status: "REJECTED" }),
  ]);
  for (const query of ["order shipped", "order_shipped", "नमस्ते"])
    assert.deepEqual(names(filterRows(rows, query, "")), ["order_shipped"]);
  assert.deepEqual(names(filterRows(rows, "", "rejected")), ["sale"]);
  assert.deepEqual(filterRows(rows, "order", "rejected"), []);
});

test("the phone never shows a hidden template", () => {
  const english = entry();
  const hindi = entry({ language: "hi", status: "REJECTED" });
  const sale = entry({ name: "sale" });
  const rows = templateRows([english, hindi, sale]);
  assert.equal(shownEntry(rows, english.id, ""), english);
  // A language chosen by hand stays, although the filter found another one.
  assert.equal(shownEntry(rows, english.id, "rejected"), english);
  assert.equal(shownEntry(rows, "gone", ""), hindi);
  assert.equal(shownEntry(rows, "gone", "approved"), english);
  assert.equal(shownEntry([rows[1]], english.id, ""), sale);
  assert.equal(shownEntry([], english.id, ""), undefined);
});

test("a new filter moves to the language it found", () => {
  const english = entry();
  const hindi = entry({ language: "hi", status: "REJECTED" });
  const rows = templateRows([english, hindi]);
  assert.equal(selectionFor(rows, english.id, "rejected"), hindi.id);
  assert.equal(selectionFor(rows, english.id, "approved"), english.id);
  // Kept for when the filter is cleared.
  assert.equal(selectionFor(rows, english.id, "draft"), english.id);
  assert.equal(selectionFor(rows, "gone", "draft"), "gone");
});

test("the phone starts with the first name on screen", () => {
  const other = entry({ name: "from_meta" });
  const order = entry({ name: "shipped", purpose: "orders" });
  assert.equal(shownEntry(templateRows([other, order]), "", ""), order);
});

test("each template offers its next step", () => {
  assert.equal(primaryAction(entry()), undefined);
  assert.equal(primaryAction(entry({ status: "REJECTED" })), "fix");
  assert.equal(
    primaryAction(entry({ status: "REJECTED", unsupported: "No." })),
    undefined,
  );
  const draft = { status: "DRAFT", editable: true, draft_id: "d" };
  assert.equal(primaryAction(entry(draft)), "edit");
  assert.equal(
    primaryAction(entry({ status: "SUBMISSION_UNCONFIRMED", can_retry: true })),
    "retry",
  );
});

test("Meta's codes read as words and sentences stay as written", () => {
  assert.equal(rejectionText("INVALID_FORMAT"), "Invalid format");
  const sentence = "Simulated rejection for review practice.";
  assert.equal(rejectionText(sentence), sentence);
  assert.equal(
    statusText(entry({ status: "REJECTED", rejection: "INVALID_FORMAT" })),
    "Meta rejected this. Invalid format",
  );
  assert.equal(
    statusText(entry({ unsupported: "The inbox cannot send this." })),
    "The inbox cannot send this.",
  );
  assert.equal(statusText(entry({ status: "PAUSED" })), "Paused");
});

test("a customer name replaces only the name samples", () => {
  const item = entry({
    header: "For {{first_name}}",
    header_parameter: "first_name",
    body: "Hi {{customer_name}}, {{first_name}}: {{order_number}} {{1}}",
    examples: {
      customer_name: "Sam Rivera",
      first_name: "Sam",
      order_number: "ORD-1042",
      1: "one",
      "header:first_name": "Sam",
    },
  });
  const { values, headerValue } = valuesFor(item, "Priya Rao");
  assert.equal(values.customer_name, "Priya Rao");
  assert.equal(values.first_name, "Priya");
  assert.equal(values.order_number, "ORD-1042");
  assert.equal(values[1], "one");
  assert.equal(headerValue, "Priya");
  const blank = valuesFor(item, "  ");
  assert.equal(blank.values.customer_name, "Sam Rivera");
  assert.equal(blank.headerValue, "Sam");
  assert.equal(hasCustomerName(item), true);
  assert.equal(hasCustomerName(entry({ body: "Hi {{1}}, hello." })), false);
});

test("every starter has a known purpose", () => {
  for (const starter of starters)
    assert.equal(
      purposes[starterDefinition(starter, []).purpose],
      starter.group,
    );
});
