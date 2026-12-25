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
    if (busy) pressed.current = focused();
    else if (focused() === document.body) focus(pressed.current);
    if (!busy) pressed.current = null;
  }, [busy]);

  // A phone shows the list or the chat, so opening or closing one hides the other.
  const list = useRef<HTMLDivElement>(null);
  const shown = useRef(selected);
  useLayoutEffect(() => {
    const last = shown.current;
    shown.current = selected;
    if (!phone || last === selected) return;
    if (selected) {
      if (list.current?.contains(focused()))
        focus(document.querySelector(".thread-back"));
    } else if (focused() === document.body)
      focus(list.current?.querySelector(`[data-chat="${last}"]`));
  }, [selected, phone]);
  return list;
}
