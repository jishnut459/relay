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
  const [showLatest, setShowLatest] = useState(false);
  const remember = useCallback(() => {
    const area = viewport.current;
    if (!area) return;
    lastSizes.current = sizes(area);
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
          saved.offset;
    }
    setShowLatest(
      !pinned.current &&
        area.scrollHeight - area.clientHeight - area.scrollTop > 48,
    );
    remember();
  }, [remember]);
  const jumpToLatest = useCallback(() => {
    pinned.current = true;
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
