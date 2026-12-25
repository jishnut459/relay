import test from "node:test";
import assert from "node:assert/strict";
import {
  accept,
  edit,
  editedAt,
  keyFor,
  setMode,
  startSend,
  undoStart,
  unsettled,
  unsentReply,
} from "./drafts.ts";

const typed = (body, media = "") => edit({}, "a", "reply", { body, media });
const sending = (body, media) =>
  startSend(typed(body, media), "a", "reply", "key-1");
const sent = (d, key = "key-1") => accept(d, "a", [key]);
const left = (d) => {
  const { body, media } = d.a?.reply ?? { body: "", media: "" };
  return { body, media };
};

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
    "key-2",
  );
  const done = sent(edit(note, "a", "note", { body: "Ask Meera" }), "key-2");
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
  assert.deepEqual(left(d), { body: "Hello you", media: "m1" });
  // Neither does the success of another message.
  assert.equal(sent(d, "key-2"), d);
  assert.equal(accept(d, "b", ["key-1"]), d);
  assert.equal(accept(d, "a", [null, undefined]), d);
});

test("only an unchanged message is sent again with its key", () => {
  const failed = sending("Hello", "m1");
  assert.equal(keyFor(failed.a.reply), "key-1");
  assert.equal(unsettled(failed.a.reply), undefined);
  for (const change of [
    { body: "Hello you" },
    { media: "" },
    { media: "m2" },
  ]) {
    const { reply } = edit(failed, "a", "reply", change).a;
    assert.notEqual(keyFor(reply), "key-1");
    assert.equal(unsettled(reply).key, "key-1");
  }
  // Emptied, then typed again.
  let d = edit(failed, "a", "reply", { body: "", media: "" });
  assert.equal(unsentReply(d, "a"), "");
  d = edit(d, "a", "reply", { body: "Hello", media: "m1" });
  assert.equal(keyFor(d.a.reply), "key-1");
  // Once accepted, the same words are a new message.
  d = edit(sent(failed), "a", "reply", { body: "Hello", media: "m1" });
  assert.notEqual(keyFor(d.a.reply), "key-1");
  assert.notEqual(keyFor(typed("Hi").a.reply), keyFor(typed("Hi").a.reply));
});

test("a send that never left puts the earlier attempt back", () => {
  const failed = edit(sending("Hello"), "a", "reply", { body: "Hello you" });
  const earlier = unsettled(failed.a.reply);
  let d = startSend(failed, "a", "reply", "key-2");
  d = edit(d, "a", "reply", { body: "Hello you there" });
  assert.equal(
    left(sent(undoStart(d, "a", "reply", earlier))).body,
    " you there",
  );
  // Edited meanwhile, so nothing can be told apart.
  d = edit(d, "a", "reply", { body: "Hallo you" });
  assert.equal(
    left(sent(undoStart(d, "a", "reply", earlier))).body,
    "Hallo you",
  );
});

test("a chat keeps its selected mode, and empty chats are forgotten", () => {
  const d = setMode({}, "a", "note");
  assert.equal(d.a.mode, "note");
  assert.deepEqual(setMode(d, "a", "reply"), {});
  assert.deepEqual(sent(sending("Hi")), {});
  assert.equal(unsentReply(edit({}, "a", "note", { body: "x" }), "a"), "");
});
