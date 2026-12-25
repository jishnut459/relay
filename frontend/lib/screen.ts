export type Screen = "phone" | "tablet" | "laptop" | "desktop";

/** The most a phone held sideways measures from top to bottom. */
const phoneHeight = 500;
const narrow = "(max-width: 720px)";
const sideways = `(pointer: coarse) and (max-height: ${phoneHeight}px) and (max-width: 1000px)`;
const tablet = "(max-width: 1000px)";
const desktop = "(min-width: 1280px)";

/** The media queries that decide the screen. */
export const screenQueries = [narrow, sideways, tablet, desktop];

/**
 * The layout for a window. A short touch screen is a phone held sideways, but
 * a keyboard can make a tablet's window as short. `shortSide`, the device's
 * shorter side in CSS pixels, tells them apart.
 */
export function screenFor(
  matches: (query: string) => boolean,
  shortSide: number,
): Screen {
  if (matches(narrow)) return "phone";
  if (matches(sideways) && shortSide <= phoneHeight) return "phone";
  if (matches(tablet)) return "tablet";
  return matches(desktop) ? "desktop" : "laptop";
}
