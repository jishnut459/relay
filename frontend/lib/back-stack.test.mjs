import test from "node:test";
import assert from "node:assert/strict";
import { createBackStack } from "./back-stack.ts";

/** A browser tab: `go` lands later, as it does in a real one, and then reports back. */
function tab(entries = [null], index = entries.length - 1) {
  let stack;
  const timers = [];
  const slowTimers = [];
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
  stack = createBackStack(history, (run, delay = 0) =>
    (delay ? slowTimers : timers).push(run),
  );
  return {
    stack,
    entries,
    settle,
    runTimers: () => timers.splice(0).forEach((run) => run()),
    dropTravels: () => travels.splice(0),
    /** Long enough for the stack to stop waiting for its own `go`. */
    wait: () => slowTimers.splice(0).forEach((run) => run()),
    /** The person travels, before any waiting timer runs. */
    travel: land,
    depth: () => history.state?.relayDepth ?? 0,
    position: () => index,
    /** A push: the browser reports no `popstate` for it. */
    travelQuietly: (to) => (index = to),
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
});

test("a jump over several entries closes each layer", () => {
  const page = tab();
  page.open("chat");
  page.open("sheet");
  page.settle();
  page.travel(-2);
  page.settle();
  assert.deepEqual(page.closed, ["sheet", "chat"]);
  assert.equal(page.depth(), 0);
});

test("a jump stops at a layer that refuses to close", () => {
  const page = tab();
  page.open("chat");
  page.open("saving", { refuses: true });
  page.settle();
  page.travel(-2);
  page.settle();
  assert.deepEqual(page.closed, ["saving"]);
  assert.equal(page.depth(), 2);
});

test("one Back does not close a layer that replaced the closed one", () => {
  const page = tab();
  const close = page.stack.add(() => {
    close();
    page.open("second");
  });
  page.settle();
  page.travel(-1);
  page.settle();
  assert.deepEqual(page.closed, []);
  assert.equal(page.depth(), 1);
});

test("a jump past a layer that took others with it closes nothing new", () => {
  const page = tab();
  const closeChat = page.open("chat");
  const closeSheet = page.stack.add(() => {
    closeSheet();
    closeChat();
  });
  page.settle();
  page.travel(-2);
  page.settle();
  page.open("next");
  page.settle();
  assert.deepEqual(page.closed, []);
  assert.equal(page.depth(), 1);
});

test("a removal that never lands does not leave later layers unprotected", () => {
  const page = tab();
  const closeFirst = page.open("first");
  page.settle();
  closeFirst();
  page.runTimers();
  page.dropTravels();
  page.open("chat");
  page.open("sheet");
  page.settle();
  assert.equal(page.depth(), 1);
  page.wait();
  page.settle();
  assert.equal(page.depth(), 2);
  page.travel(-1);
  page.settle();
  assert.deepEqual(page.closed, ["sheet"]);
  page.travel(-1);
  page.settle();
  assert.deepEqual(page.closed, ["sheet", "chat"]);
  assert.equal(page.depth(), 0);
});

test("a removal that lands late closes nothing", () => {
  const page = tab();
  const closeFirst = page.open("first");
  page.settle();
  closeFirst();
  page.runTimers();
  page.wait();
  page.open("chat");
  page.runTimers();
  page.settle();
  assert.deepEqual(page.closed, []);
  assert.equal(page.depth(), 1);
  assert.equal(page.entries.length, 2);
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

test("a stopped stack leaves history alone", () => {
  const page = tab();
  const closeChat = page.open("chat");
  page.settle();
  page.open("sheet"); // Its entry is still to come.
  page.stack.stop();
  closeChat();
  page.settle();
  page.open("next");
  page.settle();
  page.wait();
  page.settle();
  assert.equal(page.depth(), 1);
  assert.equal(page.entries.length, 2);

  page.travel(-1);
  page.settle();
  assert.deepEqual(page.closed, []);
  assert.equal(page.entries.length, 2);
});

test("a step that was under way when the stack stopped is not repeated", () => {
  const page = tab();
  const close = page.open("chat");
  page.settle();
  close();
  page.runTimers();
  page.stack.stop();
  page.dropTravels();
  page.wait();
  page.settle();
  assert.equal(page.depth(), 1);
});

/** A router's push: it adds an entry without a depth, some time after the click. */
const arrive = (page) => {
  const index = page.entries.length;
  page.entries.push({ page: index });
  page.travelQuietly(index);
  page.stack.landed();
};

test("closing a sheet does not cancel a move to another page", () => {
  const page = tab();
  const closeSheet = page.open("sheet");
  page.settle();
  let moves = 0;
  page.stack.leave(() => moves++);
  closeSheet();
  page.settle();
  assert.equal(moves, 1);
  assert.equal(page.depth(), 1); // No `go` while the move is under way.

  arrive(page);
  page.settle();
  assert.equal(page.depth(), 0);
  assert.equal(page.entries.length, 3);

  // One Back passes the sheet's leftover entry.
  page.travel(-1);
  page.settle();
  assert.equal(page.position(), 0);
  assert.deepEqual(page.closed, []);
});

test("a move waits for our own step to land", () => {
  const page = tab();
  const closeSheet = page.open("sheet");
  page.settle();
  closeSheet();
  page.runTimers();
  let moves = 0;
  page.stack.leave(() => moves++);
  assert.equal(moves, 0);
  page.settle();
  assert.equal(moves, 1);
  assert.equal(page.depth(), 0);
});

test("a layer on the new page is protected once the page shows", () => {
  const page = tab();
  page.stack.leave(() => {});
  page.open("dialog");
  page.settle();
  assert.equal(page.depth(), 0);
  arrive(page);
  page.settle();
  assert.equal(page.depth(), 1);
  page.travel(-1);
  page.settle();
  assert.deepEqual(page.closed, ["dialog"]);
});

test("Back during a move closes layers again", () => {
  const page = tab();
  page.open("chat");
  page.settle();
  page.stack.leave(() => {});
  page.travel(-1);
  page.settle();
  assert.deepEqual(page.closed, ["chat"]);
  assert.equal(page.depth(), 0);
});

/** A tab whose current page was opened from the one before it. */
const opened = () => tab([null, { relayParent: true }]);

test("closing a page returns to the one it was opened from", () => {
  const page = opened();
  page.open("sheet");
  page.settle();
  assert.equal(page.depth(), 1);
  page.stack.close(() => assert.fail("replaced"));
  page.settle();
  page.stack.landed();
  assert.equal(page.position(), 0);
  // The sheet leaves with its page, so nothing asks it to close.
  assert.deepEqual(page.closed, []);
});

test("a page opened by its address is replaced, below its layers", () => {
  const page = tab();
  page.open("sheet");
  page.settle();
  let replacedAt;
  page.stack.close(() => (replacedAt = page.position()));
  page.settle();
  assert.equal(replacedAt, 0);
});

test("closing twice steps back once", () => {
  const page = tab([null, null, { relayParent: true }]);
  page.settle();
  page.stack.close(() => {});
  page.stack.close(() => {});
  page.settle();
  assert.equal(page.position(), 1);
});

test("a stopped stack starts no move", () => {
  const page = tab();
  page.settle();
  page.stack.stop();
  page.stack.leave(() => assert.fail("moved"));
  page.settle();
});
