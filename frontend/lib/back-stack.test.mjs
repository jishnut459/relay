import test from "node:test";
import assert from "node:assert/strict";
import { createBackStack } from "./back-stack.ts";

/** A browser tab: `go` lands later, as it does in a real one, and then reports back. */
function tab(entries = [null], index = entries.length - 1) {
  let stack;
  const timers = [];
  const travels = [];
  const land = (delta) => {
    const next = index + delta;
    if (next < 0 || next >= entries.length) return;
    index = next;
    stack.popped();
  };
  const history = {
    get state() {
      return entries[index];
    },
    pushState(state) {
      entries.splice(++index, Infinity, state);
    },
    go: (delta) => travels.push(delta),
  };
  const settle = () => {
    while (timers.length || travels.length)
      if (timers.length) timers.shift()();
      else land(travels.shift());
  };
  stack = createBackStack(history, (run) => timers.push(run));
  return {
    entries,
    settle,
    runTimers: () => timers.splice(0).forEach((run) => run()),
    dropTravels: () => travels.splice(0),
    /** The person travels, before any waiting timer runs. */
    travel: land,
    depth: () => history.state?.relayDepth ?? 0,
    closed: [],
    open(name, { refuses = false, order } = {}) {
      const close = stack.add(() => {
        this.closed.push(name);
        if (!refuses) close();
      }, order);
      return close;
    },
  };
}

test("one Back closes only the top layer", () => {
  const page = tab();
  page.open("chat");
  page.open("sheet");
  page.settle();
  assert.equal(page.depth(), 2);
  assert.deepEqual(page.entries[2], { relayDepth: 2 });

  page.travel(-1);
  page.settle();
  assert.deepEqual(page.closed, ["sheet"]);
  assert.equal(page.depth(), 1);

  page.travel(-1);
  page.settle();
  assert.deepEqual(page.closed, ["sheet", "chat"]);
  assert.equal(page.depth(), 0);
});

test("closing by button removes its entry", () => {
  const page = tab();
  page.open("chat");
  const closeSheet = page.open("sheet");
  page.settle();
  closeSheet();
  page.settle();
  assert.deepEqual(page.closed, []);
  assert.equal(page.depth(), 1);
});

test("swapping sheets keeps one entry", () => {
  const page = tab();
  const closeFirst = page.open("first");
  page.settle();
  const [, entry] = page.entries;
  closeFirst();
  page.open("second");
  page.settle();
  assert.deepEqual(page.closed, []);
  assert.equal(page.depth(), 1);
  assert.equal(page.entries[1], entry);

  page.travel(-1);
  page.settle();
  assert.deepEqual(page.closed, ["second"]);
  assert.equal(page.depth(), 0);
});

test("Forward does not reopen a layer", () => {
  const page = tab();
  page.open("chat");
  page.settle();
  page.travel(-1);
  page.settle();
  page.travel(1);
  assert.equal(page.depth(), 1);
  page.settle();
  assert.deepEqual(page.closed, ["chat"]);
  assert.equal(page.depth(), 0);
});

test("a layer that refuses to close stays protected", () => {
  const page = tab();
  page.open("chat");
  page.open("saving", { refuses: true });
  page.settle();
  for (const closed of [["saving"], ["saving", "saving"]]) {
    page.travel(-1);
    page.settle();
    assert.deepEqual(page.closed, closed);
    assert.equal(page.depth(), 2);
  }
  // Pressing again before the entry is back must not reach the chat below.
  page.travel(-1);
  page.travel(-1);
  page.settle();
  assert.ok(!page.closed.includes("chat"));
  assert.equal(page.depth(), 2);
});

test("leftover entries are cleared after a reload", () => {
  const page = tab([null, { relayDepth: 1 }, { relayDepth: 2 }]);
  page.settle();
  assert.deepEqual(page.closed, []);
  assert.equal(page.depth(), 0);
});

test("two quick Backs close two layers", () => {
  const quick = tab();
  quick.open("chat");
  quick.open("sheet");
  quick.settle();
  quick.travel(-1);
  quick.travel(-1);
  quick.settle();
  assert.deepEqual(quick.closed, ["sheet", "chat"]);
  assert.equal(quick.depth(), 0);

  // Holding the Back button can skip both entries at once.
  const page = tab();
  page.open("chat");
  page.open("sheet");
  page.settle();
  page.travel(-2);
  page.settle();
  assert.deepEqual(page.closed, ["sheet", "chat"]);
  assert.equal(page.depth(), 0);
});

test("a layer opened while an entry is being removed is kept", () => {
  const page = tab();
  const closeFirst = page.open("first");
  page.settle();
  closeFirst();
  page.runTimers();
  page.open("second");
  page.settle();
  assert.deepEqual(page.closed, []);
  assert.equal(page.depth(), 1);
});

test("a Back during our own removal still closes the next layer", () => {
  const page = tab();
  page.open("chat");
  const closeSheet = page.open("sheet");
  page.settle();
  closeSheet();
  page.runTimers();
  page.travel(-2);
  page.dropTravels();
  page.settle();
  assert.deepEqual(page.closed, ["chat"]);
  assert.equal(page.depth(), 0);
});

test("a Back before a new layer has its entry closes only that layer", () => {
  const page = tab();
  page.open("chat");
  page.settle();
  page.open("sheet");
  page.travel(-1);
  page.settle();
  assert.deepEqual(page.closed, ["sheet"]);
  assert.equal(page.depth(), 1);
});

test("layers added together stack by the order they opened in", () => {
  const page = tab();
  page.open("confirm", { order: 3 });
  page.open("dialog", { order: 2 });
  page.open("chat", { order: 1 });
  page.settle();
  page.travel(-3);
  page.settle();
  assert.deepEqual(page.closed, ["confirm", "dialog", "chat"]);
  assert.equal(page.depth(), 0);
});
