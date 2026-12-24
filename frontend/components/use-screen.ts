"use client";
import { useSyncExternalStore } from "react";
import { screenFor, type Screen } from "@/lib/screen";

const coarsePointer = "(pointer: coarse)";
const touchKeyboard = "(hover: none) and (pointer: coarse)";

function watch(query: string, onChange: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function subscribeScreen(onChange: () => void) {
  window.addEventListener("resize", onChange);
  const unwatch = watch(coarsePointer, onChange);
  return () => {
    window.removeEventListener("resize", onChange);
    unwatch();
  };
}

const currentScreen = () =>
  screenFor({
    width: window.innerWidth,
    height: window.innerHeight,
    touch: window.matchMedia(coarsePointer).matches,
  });

/** Which layout the window gets. Server rendering assumes a desktop. */
export function useScreen(): Screen {
  return useSyncExternalStore<Screen>(
    subscribeScreen,
    currentScreen,
    () => "desktop",
  );
}

const subscribeTouchKeyboard = (onChange: () => void) =>
  watch(touchKeyboard, onChange);
const hasTouchKeyboard = () => window.matchMedia(touchKeyboard).matches;

/** True where the main keyboard is on screen, so it has no practical Shift+Enter. */
export function useTouchKeyboard() {
  return useSyncExternalStore(
    subscribeTouchKeyboard,
    hasTouchKeyboard,
    () => false,
  );
}
