"use client";

import { useEffect, useRef } from "react";
import { sessionSignal } from "@/lib/session";

const SAMPLE_MS = 15_000;
const IDLE_MS = 60_000;
const MAX_GAP_MS = 20_000;

export function useAgentChatActivity(path: string | undefined) {
  const thread = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = thread.current;
    if (!path || !element) return;
    const stream = crypto.randomUUID();
    let number = 0;
    let lastInteraction = Date.now();
    let lastSample = 0;
    let timer: number | undefined;

    function send(pause: boolean) {
      void fetch(`/api/v1${path}/activity`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF": "1" },
        body: JSON.stringify({ stream, number: ++number, pause }),
        keepalive: true,
        signal: sessionSignal,
      }).catch(() => {});
    }

    function pause() {
      window.clearTimeout(timer);
      timer = undefined;
      if (lastSample) {
        send(true);
        lastSample = 0;
      }
    }

    function tick() {
      const now = Date.now();
      const remaining = IDLE_MS - (now - lastInteraction);
      if (
        remaining <= 0 ||
        document.visibilityState !== "visible" ||
        !document.hasFocus()
      ) {
        pause();
        return;
      }
      if (lastSample && (now < lastSample || now - lastSample > MAX_GAP_MS)) {
        pause();
      }
      if (!lastSample || now - lastSample >= SAMPLE_MS) {
        send(false);
        lastSample = now;
      }
      window.clearTimeout(timer);
      timer = window.setTimeout(
        tick,
        Math.min(remaining, SAMPLE_MS - (now - lastSample)),
      );
    }

    function interacted(event: Event) {
      if (!event.isTrusted) return;
      lastInteraction = Date.now();
      if (timer === undefined) tick();
    }

    const events = ["pointerdown", "wheel", "touchmove", "keydown", "input"];
    events.forEach((event) =>
      element.addEventListener(event, interacted, true),
    );
    window.addEventListener("focus", tick);
    window.addEventListener("blur", pause);
    window.addEventListener("pagehide", pause);
    document.addEventListener("visibilitychange", tick);
    tick();

    return () => {
      pause();
      events.forEach((event) =>
        element.removeEventListener(event, interacted, true),
      );
      window.removeEventListener("focus", tick);
      window.removeEventListener("blur", pause);
      window.removeEventListener("pagehide", pause);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [path]);

  return thread;
}
