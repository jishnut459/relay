import test from "node:test";
import assert from "node:assert/strict";
import { isSendKey, canSend } from "./composer.ts";

const key = (extra = {}) => ({
  key: "Enter",
  shiftKey: false,
  isComposing: false,
  keyCode: 13,
  ...extra,
});

test("Enter sends; Shift+Enter, IME composition and other keys do not", () => {
  assert.equal(isSendKey(key()), true);
  assert.equal(isSendKey(key({ shiftKey: true })), false);
  assert.equal(isSendKey(key({ isComposing: true })), false);
  assert.equal(isSendKey(key({ keyCode: 229 })), false);
  assert.equal(isSendKey(key({ key: "a" })), false);
});

test("Return on a touch keyboard does not send", () => {
  assert.equal(isSendKey(key({ touch: true })), false);
  assert.equal(isSendKey(key({ touch: false })), true);
});

const ready = {
  busy: false,
  note: false,
  windowOpen: true,
  uncertain: false,
  connected: true,
  body: "Hi",
  media: "",
};

test("a reply needs content, an open window, a connection and no pending send", () => {
  assert.equal(canSend(ready), true);
  assert.equal(canSend({ ...ready, body: "  ", media: "m1" }), true);
  for (const blocked of [
    { busy: true },
    { body: "  " },
    { windowOpen: false },
    { uncertain: true },
    { connected: false },
  ])
    assert.equal(
      canSend({ ...ready, ...blocked }),
      false,
      JSON.stringify(blocked),
    );
});

test("a private note ignores reply window, delivery and connection state", () => {
  const note = {
    ...ready,
    note: true,
    windowOpen: false,
    uncertain: true,
    connected: false,
  };
  assert.equal(canSend(note), true);
  assert.equal(canSend({ ...note, body: "" }), false);
  assert.equal(canSend({ ...note, busy: true }), false);
});
