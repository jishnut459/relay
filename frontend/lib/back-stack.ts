type TabHistory = Pick<History, "state" | "pushState" | "go">;

/**
 * Lets the browser's Back close what is open on top of the page. History gets
 * one entry for each open layer, holding only its depth.
 */
export function createBackStack(
  history: TabHistory,
  schedule: (run: () => void) => void,
) {
  const layers: { onBack: () => void; order: number }[] = [];
  const depth = (): number => history.state?.relayDepth ?? 0;
  /** The depth we are at, or are travelling to while `travelling`. */
  let expected = depth();
  let travelling = false;
  let scheduled = false;

  function reconcile() {
    scheduled = false;
    // `go` lands later; `popped` reconciles again then.
    if (travelling) return;
    const current = depth();
    expected = layers.length;
    for (let next = current + 1; next <= expected; next++)
      history.pushState({ relayDepth: next }, "");
    if (current > expected) {
      travelling = true;
      history.go(expected - current);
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
    /** Call on every `popstate`. */
    popped() {
      const current = depth();
      // Zero or less when our own `go` landed, or on Forward.
      const steps = expected - current;
      expected = current;
      travelling = false;
      // A layer may still be waiting for its entry, so close one per step.
      const closing = Math.min(steps, layers.length - current);
      if (closing > 0)
        for (const layer of layers.slice(-closing).reverse()) layer.onBack();
      reconcileSoon();
    },
  };
}
