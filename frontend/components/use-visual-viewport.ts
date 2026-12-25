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
    const page = document.documentElement;
    const root = page.style;
    const drop = () => {
      root.removeProperty("--viewport-height");
      root.removeProperty("--viewport-top");
    };
    let measured = "";
    const follow = () => {
      // Unlike window.innerWidth, these ignore pinch zoom.
      const size = `${page.clientWidth}x${page.clientHeight}`;
      // Zooming in also shows less of the page, but must not change the layout.
      if (Math.abs(view.scale - 1) > 0.01) {
        // After the window changes, the CSS defaults fit better than an old size.
        if (size !== measured) drop();
        return;
      }
      measured = size;
      root.setProperty("--viewport-height", `${view.height}px`);
      root.setProperty("--viewport-top", `${view.offsetTop}px`);
    };
    follow();
    view.addEventListener("resize", follow);
    view.addEventListener("scroll", follow);
    window.addEventListener("resize", follow);
    return () => {
      view.removeEventListener("resize", follow);
      view.removeEventListener("scroll", follow);
      window.removeEventListener("resize", follow);
      drop();
    };
  }, [active]);
}
