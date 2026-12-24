export type Screen = "phone" | "tablet" | "laptop" | "desktop";

const phone =
  "(max-width: 720px), (pointer: coarse) and (max-height: 500px) and (max-width: 1000px)";
const tablet = "(max-width: 1000px)";
const desktop = "(min-width: 1280px)";

/** The media queries that decide the screen. */
export const screenQueries = [phone, tablet, desktop];

/**
 * The layout for a window. A short touch screen is a phone held sideways;
 * the width limit keeps a tablet from switching when its keyboard opens.
 */
export function screenFor(matches: (query: string) => boolean): Screen {
  if (matches(phone)) return "phone";
  if (matches(tablet)) return "tablet";
  return matches(desktop) ? "desktop" : "laptop";
}
