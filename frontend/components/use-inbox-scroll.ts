"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";

const sizes = (area: HTMLElement) =>
  [area.clientWidth, area.clientHeight, area.scrollHeight].join();

export function useInboxScroll(scope: string, revision: unknown) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const anchor = useRef<{ id: string; offset: number } | null>(null);
  const lastSizes = useRef("");
  const last = useRef({ top: 0, width: 0 });
  const [showLatest, setShowLatest] = useState(false);
  const remember = useCallback(() => {
    const area = viewport.current;
    if (!area) return;
    lastSizes.current = sizes(area);
    last.current = { top: area.scrollTop, width: area.clientWidth };
    const top = area.getBoundingClientRect().top;
    const item = Array.from(
      area.querySelectorAll<HTMLElement>("[data-timeline-id]"),
    ).find((node) => node.getBoundingClientRect().bottom > top);
    anchor.current = item
      ? {
          id: item.dataset.timelineId!,
          offset: item.getBoundingClientRect().top - top,
        }
      : null;
  }, []);
  const restore = useCallback(() => {
    const area = viewport.current;
    if (!area) return;
    // The reader may have scrolled since, with the event still to come. At the very
    // end the browser moved them, and a new width moves every message.
    const end = area.scrollHeight - area.clientHeight;
    const moved =
      area.clientWidth === last.current.width && area.scrollTop < end - 1
        ? area.scrollTop - last.current.top
        : 0;
    if (moved < -1) pinned.current = false;
    if (pinned.current) area.scrollTop = area.scrollHeight;
    else if (anchor.current) {
      const saved = anchor.current;
      const item = Array.from(
        area.querySelectorAll<HTMLElement>("[data-timeline-id]"),
      ).find((node) => node.dataset.timelineId === saved.id);
      if (item)
        area.scrollTop +=
          item.getBoundingClientRect().top -
          area.getBoundingClientRect().top -
          (saved.offset - moved);
    }
    setShowLatest(
      !pinned.current &&
        area.scrollHeight - area.clientHeight - area.scrollTop > 48,
    );
    remember();
  }, [remember]);
  const jumpToLatest = useCallback(() => {
    pinned.current = true;
    last.current.top = 0;
    restore();
  }, [restore]);
  const onScroll = useCallback(() => {
    const area = viewport.current;
    if (!area) return;
    // A resize moves the messages too, but the reader has not left their place.
    if (sizes(area) !== lastSizes.current) return restore();
    pinned.current =
      area.scrollHeight - area.clientHeight - area.scrollTop < 48;
    setShowLatest(!pinned.current);
    remember();
  }, [remember, restore]);
  useLayoutEffect(() => {
    pinned.current = true;
    last.current.top = 0;
    anchor.current = null;
    setShowLatest(false);
  }, [scope]);
  useLayoutEffect(() => restore(), [scope, revision, restore]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(restore);
    if (viewport.current) observer.observe(viewport.current);
    if (content.current) observer.observe(content.current);
    return () => observer.disconnect();
  }, [scope, restore]);
  return { viewport, content, onScroll, showLatest, jumpToLatest };
}
