"use client";
import { useLayoutEffect, useRef } from "react";

const focused = () => document.activeElement;
const focus = (element: Element | null | undefined) =>
  (element as HTMLElement | null | undefined)?.focus({ preventScroll: true });

/** Keeps the keyboard's place in the inbox when the focused control goes away. */
export function useInboxFocus(busy: boolean, selected: string, phone: boolean) {
  // Buttons are disabled while an action runs, and that drops their focus.
  const pressed = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (!busy) {
      if (focused() === document.body) focus(pressed.current);
      return;
    }
    const control = focused();
    pressed.current = control?.matches(":disabled") ? control : null;
    // Someone who clicks elsewhere meanwhile, as to select text, stays there.
    const moved = () => (pressed.current = null);
    window.addEventListener("pointerdown", moved, true);
    return () => window.removeEventListener("pointerdown", moved, true);
  }, [busy]);

  // A phone shows the list or the chat, so opening or closing one hides the other.
  const list = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(selected);
  const closed = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const last = shown.current;
    shown.current = selected;
    if (!phone || last === selected) return;
    if (selected) {
      if (list.current?.contains(focused()))
        focus(document.querySelector(".thread-back"));
    } else if (focused() === document.body) {
      closed.current = list.current!.querySelector(`[data-chat="${last}"]`);
      focus(closed.current ?? heading.current);
    }
  }, [selected, phone]);
  // The closed chat can also leave the list later, as when it was resolved.
  useLayoutEffect(() => {
    if (!closed.current || closed.current.isConnected) return;
    closed.current = null;
    if (focused() === document.body) focus(heading.current);
  });
  return { list, heading };
}
