export type Screen = "phone" | "tablet" | "laptop" | "desktop";

/**
 * The layout for a window size. A short touch screen is a phone held sideways;
 * the width limit keeps a tablet from switching when its keyboard opens.
 */
export function screenFor({
  width,
  height,
  touch,
}: {
  width: number;
  height: number;
  touch: boolean;
}): Screen {
  if (width <= 720 || (touch && height <= 500 && width <= 1000)) return "phone";
  if (width <= 1000) return "tablet";
  return width < 1280 ? "laptop" : "desktop";
}
