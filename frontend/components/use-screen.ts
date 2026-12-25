"use client";
import { useSyncExternalStore } from "react";
import { screenFor, screenQueries, type Screen } from "@/lib/screen";

const touchKeyboard = "(hover: none) and (pointer: coarse)";
const touchScreen = "(pointer: coarse)";

function watch(query: string, onChange: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function subscribeScreen(onChange: () => void) {
  const stops = screenQueries.map((query) => watch(query, onChange));
  return () => stops.forEach((stop) => stop());
}

// Media queries, unlike window.innerWidth, ignore pinch zoom and match the CSS.
const currentScreen = () =>
  screenFor(
    (query) => window.matchMedia(query).matches,
    Math.min(window.screen.width, window.screen.height),
  );

/** Which layout the window gets. Server rendering assumes a desktop. */
export function useScreen(): Screen {
  return useSyncExternalStore<Screen>(
    subscribeScreen,
    currentScreen,
    () => "desktop",
  );
}

const subscribeTouchScreen = (onChange: () => void) =>
  watch(touchScreen, onChange);
const hasTouchScreen = () => window.matchMedia(touchScreen).matches;

/** True where controls get touch sizes. A mouse on a wider screen does not. */
export function useTouchSizes() {
  const screen = useScreen();
  const touch = useSyncExternalStore(
    subscribeTouchScreen,
    hasTouchScreen,
    () => false,
  );
  return touch || screen === "phone" || screen === "tablet";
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
