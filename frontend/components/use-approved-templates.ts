"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { api, Template } from "@/lib/api";
import { templateChoices } from "@/lib/template-fills";

const fresh = 60_000;

/**
 * The templates this workspace can send. Meta's catalog is slow, so it loads
 * when `wanted`, and again only after a while or on `refresh`.
 */
export function useApprovedTemplates(
  base: string,
  request: typeof api,
  wanted: boolean,
) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready">("idle");
  const [error, setError] = useState("");
  const latest = useRef(0);
  const loadedAt = useRef(-Infinity);
  const refresh = useCallback(async () => {
    const run = ++latest.current;
    loadedAt.current = Date.now();
    setStatus((now) => (now === "ready" ? now : "loading"));
    let result: Template[] = [];
    let problem = "";
    try {
      result = await request<Template[]>(`${base}/templates`);
    } catch (cause) {
      problem = (cause as Error).message;
    }
    if (run !== latest.current) return;
    // A list that failed to load is tried again the next time it is needed.
    if (problem) loadedAt.current = -Infinity;
    setTemplates(result);
    setError(problem);
    setStatus("ready");
  }, [base, request]);
  useEffect(() => {
    if (wanted && Date.now() - loadedAt.current > fresh) void refresh();
  }, [wanted, refresh]);
  useEffect(() => () => void latest.current++, []);
  const choices = useMemo(() => templateChoices(templates), [templates]);
  return { choices, loading: status !== "ready", error, refresh };
}
