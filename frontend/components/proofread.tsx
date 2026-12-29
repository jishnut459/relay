"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { Check, PencilSparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { api } from "@/lib/api";
import { looksWrong } from "@/lib/spelling-hint";
import { partText, textChanges, type Part } from "@/lib/text-changes";

const TIMEOUT = 25_000;
const noAnswer = "Proofread could not load. Try again.";

type Result = {
  /** The chat and message type, and the text, that this is about. */
  place: string;
  text: string;
  state: "loading" | "ready" | "failed";
  problem?: string;
  /** Some lines had no safe correction, so they are as they were. */
  skipped?: boolean;
  parts: Part[];
};

/** Corrects a message on request. It never changes one by itself. */
export function useProofread({
  request,
  base,
  place,
  text,
  onChange,
}: {
  request: typeof api;
  base: string;
  place: string;
  text: string;
  onChange: (text: string) => void;
}) {
  const [enabledFor, setEnabledFor] = useState("");
  const [result, setResult] = useState<Result>();
  const [wrong, setWrong] = useState("");
  // The icon must not light up again for a correction just used.
  const [used, setUsed] = useState("");
  const run = useRef(0);
  const enabled = enabledFor === base;

  useEffect(() => {
    let current = true;
    request<{ enabled: boolean }>(`${base}/proofread`)
      .then((status) => {
        if (current && status.enabled) setEnabledFor(base);
      })
      // Without an answer the button stays away, and replies work as before.
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [request, base]);

  useEffect(() => {
    if (!enabled || text.trim().length < 4) return;
    let current = true;
    const timer = setTimeout(() => {
      looksWrong(text)
        .then((found) => {
          if (current) setWrong(found ? text : "");
        })
        // Only a hint. Pressing the icon works without it.
        .catch(() => {});
    }, 700);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [enabled, text]);

  // Typing or changing chat makes the result out of date, so it goes away.
  const shown =
    result?.place === place && result.text === text ? result : undefined;
  function close() {
    run.current++;
    setResult(undefined);
  }
  return {
    enabled,
    shown,
    close,
    hint: !!wrong && wrong === text && text !== used && !shown,
    async start() {
      const id = ++run.current;
      const asked = { place, text, parts: [] };
      const finish = (change: Partial<Result>) => {
        if (id === run.current)
          setResult({ ...asked, state: "ready", ...change });
      };
      setResult({ ...asked, state: "loading" });
      try {
        const answer = await request<{ text: string; skipped: boolean }>(
          `${base}/proofread`,
          "POST",
          { text },
          TIMEOUT,
        );
        finish({
          skipped: answer.skipped,
          parts: textChanges(text.trim(), answer.text),
        });
      } catch (e) {
        // Only an answer from the server has a status.
        const { message, status } = e as Error & { status?: number };
        finish({ state: "failed", problem: status ? message : noAnswer });
      }
    },
    toggle(index: number, used: boolean) {
      setResult(
        (r) =>
          r && {
            ...r,
            parts: r.parts.map((part, i) =>
              i === index && part.change
                ? { ...part, change: { ...part.change, used } }
                : part,
            ),
          },
      );
    },
    use(box: HTMLTextAreaElement | null, touch: boolean) {
      if (!shown) return;
      const next = shown.parts.map(partText).join("");
      setUsed(next);
      close();
      // Entered like typing, so Ctrl+Z brings the original back. On touch
      // screens the focus would open the keyboard.
      if (box && !touch) {
        box.focus();
        box.select();
        if (document.execCommand("insertText", false, next)) return;
      }
      onChange(next);
    },
  };
}
export type Proofread = ReturnType<typeof useProofread>;

/** What the icon says, also to a screen reader. */
export const proofreadLabel = (proofread: Proofread) =>
  proofread.hint ? "Proofread, mistakes found" : "Proofread";

export function ProofreadPanel({
  proofread,
  inputRef,
  touch,
}: {
  proofread: Proofread;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  touch: boolean;
}) {
  const { shown } = proofread;
  const [picked, setPicked] = useState<{ text: string; index: number }>();
  if (!shown) return null;
  const { state, parts, skipped } = shown;
  const changes = parts.filter((part) => part.change);
  const index = picked?.text === shown.text ? picked.index : -1;
  const open = parts[index]?.change && parts[index];
  const clean = state === "ready" && !changes.length;
  const choose = (used: boolean) => {
    proofread.toggle(index, used);
    setPicked(undefined);
  };
  const Icon = clean && !skipped ? Check : PencilSparkles;
  return (
    <section aria-label="Proofread" className="proofread-panel">
      <header>
        <Icon size={17} aria-hidden="true" />
        <p role="status">
          {state === "loading"
            ? "Proofreading…"
            : state === "failed"
              ? shown.problem
              : !clean
                ? "Proofread"
                : skipped
                  ? "No safe correction found. Check this one yourself."
                  : "Nothing to suggest"}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Close proofread"
          onClick={proofread.close}
        >
          <X />
        </Button>
      </header>
      {changes.length > 0 && (
        <>
          <p className="proofread-text">
            {parts.map((part, i) =>
              part.change ? (
                <button
                  key={i}
                  type="button"
                  data-used={part.change.used || undefined}
                  aria-expanded={i === index}
                  aria-label={
                    part.change.used
                      ? `${part.text.trim() || "Nothing"} becomes ${part.change.to.trim() || "nothing"}`
                      : `${part.text.trim() || "Nothing"}, kept`
                  }
                  onClick={() =>
                    setPicked(
                      i === index ? undefined : { text: shown.text, index: i },
                    )
                  }
                >
                  {partText(part).trim() ? (
                    partText(part)
                  ) : (
                    <s>{part.text || part.change.to}</s>
                  )}
                </button>
              ) : (
                <span key={i}>{part.text}</span>
              ),
            )}
          </p>
          <footer>
            {open?.change ? (
              <div role="group" aria-label="Choose the words">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-pressed={!open.change.used}
                  onClick={() => choose(false)}
                >
                  {open.text.trim()
                    ? `Keep "${open.text.trim()}"`
                    : "Leave out"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-pressed={open.change.used}
                  onClick={() => choose(true)}
                >
                  {open.change.to.trim() || "Remove"}
                </Button>
              </div>
            ) : (
              <span>
                {skipped
                  ? "Some lines have no safe correction. Check them yourself."
                  : "Press a marked word to change it"}
              </span>
            )}
            <Button
              type="button"
              size="sm"
              disabled={!changes.some((part) => part.change?.used)}
              onClick={() => proofread.use(inputRef.current, touch)}
            >
              Fix it
            </Button>
          </footer>
        </>
      )}
    </section>
  );
}
