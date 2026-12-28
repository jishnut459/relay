"use client";
import { useCallback, useState } from "react";
import { startSend as markSending, type Drafts, type Mode } from "@/lib/drafts";
import type { Fills } from "@/lib/template-fills";

// Each clearing makes a new scope object, so returning to a workspace does not
// revive updates that started during an earlier visit.
const fresh = (base: string) => ({
  scope: { base, inFlight: new Set<string>() },
  drafts: {} as Drafts,
  fills: {} as Fills,
  sending: new Set<string>() as ReadonlySet<string>,
});
type Sent = Mode | "template";
const sendKey = (id: string, mode: Sent) => `${id}:${mode}`;

/**
 * Drafts, half-filled templates and in-flight sends for one workspace, held in memory. They are cleared
 * when `base` changes, and a late update from before the change is ignored.
 */
export function useDrafts(base: string) {
  const [state, setState] = useState(() => fresh(base));
  const current = state.scope.base === base ? state : fresh(base);
  if (current !== state) setState(current);
  const { scope, drafts, fills, sending } = current;
  const update = useCallback(
    (change: (drafts: Drafts) => Drafts) =>
      setState((latest) =>
        latest.scope === scope
          ? { ...latest, drafts: change(latest.drafts) }
          : latest,
      ),
    [scope],
  );
  const updateFills = useCallback(
    (change: (fills: Fills) => Fills) =>
      setState((latest) =>
        latest.scope === scope
          ? { ...latest, fills: change(latest.fills) }
          : latest,
      ),
    [scope],
  );
  const publishSends = useCallback(
    () =>
      setState((latest) =>
        latest.scope === scope
          ? { ...latest, sending: new Set(scope.inFlight) }
          : latest,
      ),
    [scope],
  );
  /** Claims a chat's send at once; false while an earlier one is unfinished. */
  const claimSend = useCallback(
    (id: string, mode: Sent) => {
      const key = sendKey(id, mode);
      if (scope.inFlight.has(key)) return false;
      scope.inFlight.add(key);
      publishSends();
      return true;
    },
    [scope, publishSends],
  );
  /** Claims a send and remembers what it holds. */
  const startSend = useCallback(
    (id: string, mode: Mode, messageKey: string) => {
      if (!claimSend(id, mode)) return false;
      update((d) => markSending(d, id, mode, messageKey));
      return true;
    },
    [claimSend, update],
  );
  /** Frees a chat's send. A draft that was not accepted stays whole. */
  const finishSend = useCallback(
    (id: string, mode: Sent) => {
      scope.inFlight.delete(sendKey(id, mode));
      publishSends();
    },
    [scope, publishSends],
  );
  const isSending = (id: string, mode: Sent) => sending.has(sendKey(id, mode));
  return {
    drafts,
    update,
    fills,
    updateFills,
    claimSend,
    startSend,
    finishSend,
    isSending,
  };
}
