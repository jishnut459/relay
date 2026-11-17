import test from "node:test";
import assert from "node:assert/strict";
import {
  slashQuery,
  matchingReplies,
  renderQuickReply,
  insertQuickReply,
} from "./quick-replies.ts";

test("slash search respects cursor, word boundaries, spaces and ordinary URLs", () => {
  assert.deepEqual(slashQuery("/", 1), { start: 0, end: 1, query: "" });
  assert.deepEqual(slashQuery("Hello /quick reply suffix", 18), {
    start: 6,
    end: 18,
    query: "quick reply",
  });
  assert.equal(slashQuery("https://example.com", 19), null);
  assert.equal(slashQuery("path/file", 9), null);
  assert.equal(slashQuery("/welcome\nnext", 13), null);
});
test("inserting replaces only the slash query and retains surrounding draft text", () => {
  assert.deepEqual(
    insertQuickReply("Before /hi after", "Hello", { start: 7, end: 10 }),
    { text: "Before Hello after", cursor: 12 },
  );
  assert.deepEqual(insertQuickReply("Old draft", "New reply", null), {
    text: "New reply",
    cursor: 9,
  });
});
test("search matches response name and body without changing saved replies", () => {
  const rows = [
    { name: "Welcome", body: "Hello there" },
    { name: "Delivery", body: "Order status" },
  ];
  assert.deepEqual(matchingReplies(rows, "WELCOME"), [rows[0]]);
  assert.deepEqual(matchingReplies(rows, "status"), [rows[1]]);
  assert.deepEqual(matchingReplies(rows, "missing"), []);
});
test("variables are rendered once; missing/unsupported values are explicit", () => {
  assert.deepEqual(
    renderQuickReply("Hi #{{name}}, {{operator.first_name}} here", {
      name: "Aarav",
      "operator.first_name": "Sam",
    }),
    { text: "Hi Aarav, Sam here", missing: [] },
  );
  assert.deepEqual(
    renderQuickReply("{{city}} {{city}} {{phone}}", { phone: "" }),
    { text: "{{city}} {{city}} {{phone}}", missing: ["city", "phone"] },
  );
  assert.equal(
    renderQuickReply("Hi {{name}}", { name: "{{phone}}", phone: "123" }).text,
    "Hi {{phone}}",
  );
});
