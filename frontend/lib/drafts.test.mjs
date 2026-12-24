import test from "node:test";
import assert from "node:assert/strict";
import { edit, setMode, clearSent, unsentReply } from "./drafts.ts";

test("drafts stay with their chat and mode", () => {
  let d = edit({}, "a", "reply", { body: "Hi" });
  d = edit(d, "a", "note", { body: "Ask Meera" });
  d = edit(d, "b", "reply", { media: "m1" });
  assert.equal(d.a.reply.body, "Hi");
  assert.equal(d.a.note.body, "Ask Meera");
  assert.equal(unsentReply(d, "a"), "Hi");
  assert.equal(unsentReply(d, "b"), "Attachment");
});

test("a finished send clears only what was sent", () => {
  const d = edit(edit({}, "a", "reply", { body: "Hi" }), "b", "reply", {
    body: "Yo",
  });
  const sent = { body: "Hi", media: "" };
  assert.equal(clearSent(d, "a", "reply", sent).b.reply.body, "Yo");
  assert.equal(unsentReply(clearSent(d, "a", "reply", sent), "a"), "");
  assert.equal(
    clearSent(d, "a", "reply", { body: "Older", media: "" }).a.reply.body,
    "Hi",
  );
  // An attachment added while the text was sending is not lost.
  const attached = edit(d, "a", "reply", { media: "m1" });
  assert.equal(clearSent(attached, "a", "reply", sent).a.reply.body, "Hi");
});

test("a finished send keeps the other mode", () => {
  let d = edit({}, "a", "reply", { body: "Hi" });
  d = edit(d, "a", "note", { body: "Ask Meera" });
  const next = clearSent(d, "a", "reply", { body: "Hi", media: "" });
  assert.equal(next.a.reply.body, "");
  assert.equal(next.a.note.body, "Ask Meera");
});

test("a chat keeps its selected mode, and empty chats are forgotten", () => {
  const d = setMode({}, "a", "note");
  assert.equal(d.a.mode, "note");
  assert.deepEqual(setMode(d, "a", "reply"), {});
  const typed = edit({}, "a", "reply", { body: "Hi" });
  assert.deepEqual(
    clearSent(typed, "a", "reply", { body: "Hi", media: "" }),
    {},
  );
  assert.equal(unsentReply(edit({}, "a", "note", { body: "x" }), "a"), "");
});
