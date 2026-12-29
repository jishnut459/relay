"use client";
import { useLayoutEffect, useMemo, useRef } from "react";
import { flushSync } from "react-dom";
import { createBackStack } from "@/lib/back-stack";

let stack: ReturnType<typeof createBackStack> | undefined;

/** One stack for the page's lifetime, created in the browser on first use. */
function backStack() {
  if (!stack) {
    // Our own steps back must not bring back the scroll position of another page.
    window.history.scrollRestoration = "manual";
    stack = createBackStack(window.history, (run, delay = 0) =>
      setTimeout(run, delay),
    );
    window.addEventListener("popstate", stack.popped);
  }
  return stack;
}

/** Stops our own history steps for good, before the page reloads. */
export const stopBackLayers = () => backStack().stop();

/** Runs a move to another page without our own history steps cancelling it. */
export const leavePage = (run: () => void) => backStack().leave(run);

/** Returns to the page this one was opened from, or puts one in its place. */
export const closePage = (replace: () => void) => backStack().close(replace);

/** For a move that turned out to lead nowhere. */
export const stayOnPage = () => backStack().landed();

/** Tells the stack that the page at `pathname` now shows. */
export function useLanding(pathname: string) {
  useLayoutEffect(() => {
    backStack().landed();
  }, [pathname]);
}

let opened = 0;

/**
 * While `active`, the device's Back calls `onBack` instead of leaving the page.
 *
 * Pass `open` when a layer can be open but not active, as on a wide screen.
 * Layers then stack in the order they opened, not the order in which they
 * became active: turning a tablet upright activates several at once.
 */
export function useBackLayer(
  active: boolean,
  onBack: () => void,
  open: boolean = active,
): void {
  const latest = useRef(onBack);
  const order = useMemo(() => (open ? ++opened : 0), [open]);
  useLayoutEffect(() => {
    latest.current = onBack;
  });
  useLayoutEffect(() => {
    const stack = backStack();
    // The stack checks next whether the layer closed, so do not batch the update.
    if (active)
      return stack.add(() => flushSync(() => latest.current()), order);
  }, [active, order]);
}
