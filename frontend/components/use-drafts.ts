"use client";
import { useCallback, useState } from "react";
import {
  endSend,
  startSend as markSending,
  type Drafts,
  type Mode,
} from "@/lib/drafts";

// Each clearing makes a new scope object, so returning to a workspace does not
// revive updates that started during an earlier visit.
const fresh = (base: string) => ({
  scope: { base, inFlight: new Set<string>() },
  drafts: {} as Drafts,
  sending: new Set<string>() as ReadonlySet<string>,
});
const sendKey = (id: string, mode: Mode) => `${id}:${mode}`;

/**
 * Drafts and in-flight sends for one workspace, held in memory. They are cleared
 * when `base` changes, and a late update from before the change is ignored.
 */
export function useDrafts(base: string) {
  const [state, setState] = useState(() => fresh(base));
  const current = state.scope.base === base ? state : fresh(base);
  if (current !== state) setState(current);
  const { scope, drafts, sending } = current;
  const update = useCallback(
    (change: (drafts: Drafts) => Drafts) =>
      setState((latest) =>
        latest.scope === scope
          ? { ...latest, drafts: change(latest.drafts) }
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
  const startSend = useCallback(
    (id: string, mode: Mode) => {
      const key = sendKey(id, mode);
      if (scope.inFlight.has(key)) return false;
      scope.inFlight.add(key);
      publishSends();
      update((d) => markSending(d, id, mode));
      return true;
    },
    [scope, publishSends, update],
  );
  /** Frees a chat's send. The draft stays whole unless it was accepted before. */
  const finishSend = useCallback(
    (id: string, mode: Mode) => {
      scope.inFlight.delete(sendKey(id, mode));
      publishSends();
      update((d) => endSend(d, id, mode, false));
    },
    [scope, publishSends, update],
  );
  const isSending = (id: string, mode: Mode) => sending.has(sendKey(id, mode));
  return { drafts, update, startSend, finishSend, isSending };
}
