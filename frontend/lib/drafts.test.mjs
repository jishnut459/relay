import test from "node:test";
import assert from "node:assert/strict";
import {
  edit,
  editedAt,
  endSend,
  setMode,
  startSend,
  unsentReply,
} from "./drafts.ts";

const typed = (body, media = "") => edit({}, "a", "reply", { body, media });
const sending = (body, media) => startSend(typed(body, media), "a", "reply");
const sent = (d) => endSend(d, "a", "reply", true);
const left = (d) => d.a?.reply ?? { body: "", media: "" };

test("drafts stay with their chat and mode", () => {
  let d = edit({}, "a", "reply", { body: "Hi" });
  d = edit(d, "a", "note", { body: "Ask Meera" });
  d = edit(d, "b", "reply", { media: "m1" });
  assert.equal(d.a.reply.body, "Hi");
  assert.equal(d.a.note.body, "Ask Meera");
  assert.equal(unsentReply(d, "a"), "Hi");
  assert.equal(unsentReply(d, "b"), "Attachment");
});

test("a finished send clears only its own chat and mode", () => {
  let d = edit(sending("Hi"), "b", "reply", { body: "Yo" });
  d = edit(d, "a", "note", { body: "Ask Meera" });
  d = sent(setMode(d, "a", "note"));
  assert.equal(d.b.reply.body, "Yo");
  assert.equal(d.a.reply.body, "");
  assert.equal(d.a.note.body, "Ask Meera");
  assert.equal(d.a.mode, "note");
  const note = startSend(
    edit(typed("Hi"), "a", "note", { body: "Ask" }),
    "a",
    "note",
  );
  const done = endSend(
    edit(note, "a", "note", { body: "Ask Meera" }),
    "a",
    "note",
    true,
  );
  assert.equal(done.a.note.body, " Meera");
  assert.equal(done.a.reply.body, "Hi");
});

test("text added after the sent text stays, exactly as typed", () => {
  const add = (body) =>
    left(sent(edit(sending("Hello"), "a", "reply", { body }))).body;
  assert.equal(add("HelloHow are you"), "How are you");
  assert.equal(add("Hello\n\nHow "), "\n\nHow ");
  // The same message again.
  assert.equal(add("HelloHello"), "Hello");
  // What was sent is not trimmed.
  const spaced = edit(sending(" Hello "), "a", "reply", { body: " Hello Hi" });
  assert.equal(left(sent(spaced)).body, "Hi");
});

test("changing the sent text while it is sending keeps the whole draft", () => {
  for (const body of ["Oh, Hello", "Hexllo", "Hell"])
    assert.equal(
      left(sent(edit(sending("Hello", "m1"), "a", "reply", { body }))).body,
      body,
    );
  // Deleted and typed again, one letter at a time or in one go.
  let d = sending("Hello");
  for (const body of ["", "H", "Hello", "Hello there"])
    d = edit(d, "a", "reply", { body });
  assert.equal(left(sent(d)).body, "Hello there");
  d = editedAt(sending("Hello"), "a", "reply", 0);
  d = edit(d, "a", "reply", { body: "Hello there" });
  assert.equal(left(sent(d)).body, "Hello there");
  d = editedAt(sending("Hello"), "a", "reply", 5);
  d = edit(d, "a", "reply", { body: "Hello there" });
  assert.equal(left(sent(d)).body, " there");
});

test("only the attachment that was sent is cleared", () => {
  const swap = (d, media) => left(sent(edit(d, "a", "reply", { media })));
  assert.deepEqual(swap(sending("Hi"), "m1"), { body: "", media: "m1" });
  assert.deepEqual(swap(sending("Hi", "m1"), "m2"), { body: "", media: "m2" });
  assert.deepEqual(left(sent(sending("Hi", "m1"))), { body: "", media: "" });
  const more = edit(sending("", "m1"), "a", "reply", { body: "The receipt" });
  assert.deepEqual(left(sent(more)), { body: "The receipt", media: "" });
});

test("a failed send removes nothing", () => {
  const d = edit(sending("Hello", "m1"), "a", "reply", { body: "Hello you" });
  const failed = endSend(d, "a", "reply", false);
  assert.deepEqual(failed.a.reply, { body: "Hello you", media: "m1" });
  // A later success belongs to another send.
  assert.equal(left(sent(failed)).body, "Hello you");
});

test("a chat keeps its selected mode, and empty chats are forgotten", () => {
  const d = setMode({}, "a", "note");
  assert.equal(d.a.mode, "note");
  assert.deepEqual(setMode(d, "a", "reply"), {});
  assert.deepEqual(sent(sending("Hi")), {});
  assert.equal(unsentReply(edit({}, "a", "note", { body: "x" }), "a"), "");
});
