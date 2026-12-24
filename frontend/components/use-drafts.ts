"use client";
import { useCallback, useState } from "react";
import type { Drafts } from "@/lib/drafts";

// Each clearing makes a new scope object, so returning to a workspace does not
// revive updates that started during an earlier visit.
const fresh = (base: string) => ({ scope: { base }, drafts: {} as Drafts });

/**
 * Drafts for one workspace, held in memory. They are cleared when `base`
 * changes, and a late `update` from before the change is ignored.
 */
export function useDrafts(base: string) {
  const [state, setState] = useState(() => fresh(base));
  const current = state.scope.base === base ? state : fresh(base);
  if (current !== state) setState(current);
  const { scope, drafts } = current;
  const update = useCallback(
    (change: (drafts: Drafts) => Drafts) =>
      setState((latest) =>
        latest.scope === scope
          ? { scope, drafts: change(latest.drafts) }
          : latest,
      ),
    [scope],
  );
  return { drafts, update };
}
