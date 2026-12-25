"use client";
import { useLayoutEffect } from "react";

/**
 * While `active`, sets `--viewport-height` and `--viewport-top` to the part of the
 * page that shows. iPhone and iPad keyboards cover the page without resizing it.
 */
export function useVisualViewport(active: boolean): void {
  useLayoutEffect(() => {
    const view = window.visualViewport;
    if (!active || !view) return;
    const root = document.documentElement.style;
    const follow = () => {
      // Zooming in also shows less of the page, but must not change the layout.
      if (Math.abs(view.scale - 1) > 0.01) return;
      root.setProperty("--viewport-height", `${view.height}px`);
      root.setProperty("--viewport-top", `${view.offsetTop}px`);
    };
    follow();
    view.addEventListener("resize", follow);
    view.addEventListener("scroll", follow);
    return () => {
      view.removeEventListener("resize", follow);
      view.removeEventListener("scroll", follow);
      root.removeProperty("--viewport-height");
      root.removeProperty("--viewport-top");
    };
  }, [active]);
}
