type TabHistory = Pick<History, "state" | "pushState" | "go">;
type Layer = { onBack: () => void; order: number };

/** How long to wait for our own `go` before protecting new layers anyway. */
const patience = 1000;

/**
 * Lets the browser's Back close what is open on top of the page. History gets
 * one entry for each open layer, holding only its depth.
 */
export function createBackStack(
  history: TabHistory,
  schedule: (run: () => void, delay?: number) => void,
) {
  const layers: Layer[] = [];
  const depth = (): number => history.state?.relayDepth ?? 0;
  /** The depth the next `popstate` starts from. */
  let expected = depth();
  /** Our own `go`, until it lands. */
  let trip: { to: number; late: boolean } | undefined;
  /** How many layers Back still has to close, including `asked`. */
  let closing = 0;
  /** The layer Back asked to close, until we know whether it did. */
  let asked: Layer | undefined;
  /** A move to another page that waits for our own `go` to land. */
  let waiting: (() => void) | undefined;
  /** A move to another page is under way. A `go` of ours would cancel it. */
  let leaving = false;
  /** Our own step out of a page, until it lands, and what follows it. */
  let exit: { after?: () => void } | undefined;
  let scheduled = false;
  let stopped = false;

  function startWaiting() {
    const run = waiting;
    waiting = undefined;
    if (!run) return false;
    leaving = true;
    run();
    return true;
  }

  function step(delta: number, after?: () => void) {
    const started = { after };
    exit = started;
    history.go(delta);
    schedule(() => {
      if (exit !== started) return;
      exit = undefined;
      leaving = false;
      reconcileSoon();
    }, patience);
  }

  /** Closes one layer at a time, and stops at one that stays open. */
  function closeNext() {
    if (asked) {
      closing = layers.includes(asked) ? 0 : closing - 1;
      asked = undefined;
    }
    if (closing > 0) asked = layers.at(-1);
    if (asked) asked.onBack();
    else closing = 0;
  }

  function reconcile() {
    scheduled = false;
    if (stopped) return;
    if (leaving || (trip && !trip.late)) return;
    if (startWaiting()) return;
    closeNext();
    if (asked) return reconcileSoon();
    const current = depth();
    for (let next = current + 1; next <= layers.length; next++)
      history.pushState(
        {
          ...(history.state?.relayParent && { relayParent: true }),
          relayDepth: next,
        },
        "",
      );
    expected = Math.max(current, layers.length);
    // A late `go` may still land, and a second one would go too far.
    if (current > layers.length && !trip) {
      const started = { to: layers.length, late: false };
      trip = started;
      expected = started.to;
      history.go(started.to - current);
      schedule(() => {
        if (trip !== started) return;
        started.late = true;
        reconcileSoon();
      }, patience);
    }
  }
  // Waiting a moment lets one layer replace another without touching history.
  function reconcileSoon() {
    if (scheduled) return;
    scheduled = true;
    schedule(reconcile);
  }

  // A reload keeps history entries but closes every layer.
  reconcileSoon();

  return {
    /**
     * Opens a layer on top, or below any with a higher `order`. Returns the
     * function that removes it.
     */
    add(onBack: () => void, order = Infinity) {
      const layer = { onBack, order };
      const above = layers.findIndex((other) => other.order > order);
      layers.splice(above < 0 ? layers.length : above, 0, layer);
      reconcileSoon();
      return () => {
        const index = layers.indexOf(layer);
        if (index < 0) return;
        layers.splice(index, 1);
        reconcileSoon();
      };
    },
    /**
     * Moves to another page with `run`, which may take a while to add its
     * entry. Call `landed` when the new page shows.
     */
    leave(run: () => void) {
      if (stopped || exit) return;
      waiting = run;
      if (!trip || trip.late) startWaiting();
    },
    /**
     * Leaves this page for the one it was opened from, together with any open
     * layers. Without such a page, `replace` puts one in its place.
     */
    close(replace: () => void) {
      this.leave(() => {
        const current = depth();
        if (history.state?.relayParent) step(-current - 1);
        else if (current > 0) step(-current, replace);
        else replace();
      });
    },
    /** The new page shows. Its own entry starts without layers. */
    landed() {
      if (!leaving) return;
      leaving = false;
      expected = depth();
      reconcileSoon();
    },
    /** Leaves history alone from now on, so that a reload is not cancelled. */
    stop() {
      stopped = true;
    },
    /** Call on every `popstate`. */
    popped() {
      if (stopped) return;
      if (exit) {
        const { after } = exit;
        exit = undefined;
        after?.();
        return;
      }
      // The person's own Back or Forward cancels a move that has not landed.
      leaving = false;
      const current = depth();
      // Zero when our own `go` landed, and less on Forward.
      const steps = current === trip?.to ? 0 : expected - current;
      expected = current;
      trip = undefined;
      if (asked && !layers.includes(asked)) {
        asked = undefined;
        closing--;
      }
      // A layer may still be waiting for its entry, so close one per step.
      if (steps > 0)
        closing = Math.min(closing + steps, layers.length - current);
      if (!asked) closeNext();
      reconcileSoon();
    },
  };
}
