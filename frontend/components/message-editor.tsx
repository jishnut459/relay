"use client";

import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type Ref,
} from "react";
import { cn } from "@/lib/utils";
import { pieces } from "@/lib/template-editing";
import { templateFieldLabel } from "@/lib/whatsapp-templates";

export type Range = { start: number; end: number };

export type MessageEditorHandle = {
  /** The selection now, or the last one before the focus left. */
  selection: () => Range;
  /** Replaces the text as one step that Undo can take back. */
  apply: (text: string, start: number, end?: number) => void;
};

/** The text a node stands for. A changing part counts as its {{field}}. */
function textOf(node: Node): string {
  if (node instanceof Text) return node.data.replaceAll("\u00a0", " ");
  if (node instanceof HTMLElement && node.dataset.field)
    return `{{${node.dataset.field}}}`;
  // The last break in a line only gives the caret somewhere to stand.
  if (node.nodeName === "BR") return node.nextSibling ? "\n" : "";
  const inner = [...node.childNodes].map(textOf).join("");
  return node.nodeName === "DIV" && node.parentNode instanceof HTMLElement
    ? `\n${inner}`
    : inner;
}

const contentOf = (root: HTMLElement) =>
  [...root.childNodes].map(textOf).join("");

function offsetAt(root: HTMLElement, node: Node, offset: number) {
  const range = document.createRange();
  range.selectNodeContents(root);
  range.setEnd(node, offset);
  return [...range.cloneContents().childNodes].map(textOf).join("").length;
}

function positionAt(root: HTMLElement, offset: number): [Node, number] {
  const children = [...root.childNodes];
  for (const [index, child] of children.entries()) {
    const { length } = textOf(child);
    if (child instanceof Text ? offset <= length : offset < length || !offset)
      return child instanceof Text ? [child, offset] : [root, index];
    offset -= length;
  }
  return [root, children.length];
}

function placeCaret(root: HTMLElement, { start, end }: Range) {
  document
    .getSelection()
    ?.setBaseAndExtent(...positionAt(root, start), ...positionAt(root, end));
}

const needsBreak = (text: string) => /(^|\n|\}\})$/.test(text);

/** True when the browser's own typing left only text and changing parts. */
function tidy(root: HTMLElement, text: string) {
  const children = [...root.childNodes];
  const last = children.at(-1);
  if (needsBreak(text) && last?.nodeName !== "BR") return false;
  const chips = children.filter(
    (child) => child instanceof HTMLElement && child.dataset.field,
  ).length;
  return (
    contentOf(root) === text &&
    chips === pieces(text).filter((piece) => piece.field).length &&
    children.every(
      (child) =>
        child instanceof Text ||
        (child instanceof HTMLElement && !!child.dataset.field) ||
        (child === last && child.nodeName === "BR"),
    )
  );
}

const typingPause = 800;

/**
 * A message people type straight into, where the parts that change for each
 * customer are single blocks showing their example.
 *
 * The browser does the typing, so every keyboard and input method works. The
 * text is read back after each change, and the page is only redrawn when it
 * holds something other than text and blocks. React must not render children
 * here, because the browser changes them.
 */
export function MessageEditor({
  ref,
  value,
  examples,
  label,
  placeholder,
  multiline = false,
  disabled,
  className,
  onChange,
  onSelect,
  onPart,
}: {
  ref: Ref<MessageEditorHandle>;
  value: string;
  examples: (field: string) => string;
  label: string;
  placeholder: string;
  multiline?: boolean;
  disabled?: boolean;
  className?: string;
  onChange: (text: string) => void;
  onSelect: () => void;
  /** A changing part was pressed. */
  onPart: (field: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const text = useRef(value);
  const composing = useRef(false);
  const range = useRef<Range | null>(null);
  const history = useRef({
    steps: [{ text: value, start: value.length, end: value.length }],
    at: 0,
    typedAt: 0,
  });

  const show = (field: string) => examples(field) || templateFieldLabel(field);

  function draw(next: string) {
    const root = box.current!;
    root.replaceChildren(
      ...pieces(next).map((piece) => {
        if (!piece.field) return document.createTextNode(piece.text);
        const chip = document.createElement("span");
        chip.dataset.field = piece.field;
        chip.contentEditable = "false";
        chip.className =
          "cursor-pointer rounded-sm bg-amber-100 px-0.5 box-decoration-clone";
        chip.textContent = show(piece.field);
        return chip;
      }),
      ...(needsBreak(next) ? [document.createElement("br")] : []),
    );
  }

  function selection(): Range {
    const root = box.current!;
    const now = document.getSelection();
    if (now?.rangeCount && root.contains(now.anchorNode)) {
      const picked = now.getRangeAt(0);
      if (root.contains(picked.endContainer))
        range.current = {
          start: offsetAt(root, picked.startContainer, picked.startOffset),
          end: offsetAt(root, picked.endContainer, picked.endOffset),
        };
    }
    const { length } = text.current;
    const { start, end } = range.current ?? { start: length, end: length };
    return { start: Math.min(start, length), end: Math.min(end, length) };
  }

  function record(next: string, at: Range, typed = false) {
    const past = history.current;
    const now = Date.now();
    // Letters typed in one go are taken back together.
    const joined = typed && now - past.typedAt < typingPause && past.at > 0;
    past.steps = past.steps
      .slice(0, joined ? past.at : past.at + 1)
      .slice(-200);
    past.steps.push({ text: next, ...at });
    past.at = past.steps.length - 1;
    past.typedAt = typed ? now : 0;
  }

  function set(next: string, at: Range) {
    text.current = next;
    range.current = at;
    draw(next);
    box.current!.focus();
    placeCaret(box.current!, at);
    onChange(next);
  }

  function apply(next: string, start: number, end = start) {
    record(next, { start, end });
    set(next, { start, end });
  }

  function step(by: 1 | -1) {
    const past = history.current;
    const next = past.steps[past.at + by];
    if (!next) return;
    past.at += by;
    past.typedAt = 0;
    set(next.text, { start: next.start, end: next.end });
  }

  function insert(added: string) {
    const { start, end } = selection();
    const before = text.current.slice(0, start) + added;
    apply(before + text.current.slice(end), before.length);
  }

  function wrap(mark: string) {
    const { start, end } = selection();
    const now = text.current;
    apply(
      now.slice(0, start) +
        mark +
        now.slice(start, end) +
        mark +
        now.slice(end),
      start + 1,
      end + 1,
    );
  }

  /** Reads what the browser typed. */
  function typed() {
    const root = box.current!;
    let next = contentOf(root);
    if (!multiline) next = next.replaceAll("\n", " ");
    const at = selection();
    if (next !== text.current) {
      text.current = next;
      record(next, at, true);
      onChange(next);
    }
    // Redrawing would break off a word an input method is still composing.
    if (composing.current || tidy(root, next)) return;
    draw(next);
    placeCaret(root, at);
  }

  /** Removes a changing part next to the caret whole. */
  function removePart(backwards: boolean) {
    const { start, end } = selection();
    if (start !== end) return false;
    let from = 0;
    for (const piece of pieces(text.current)) {
      const to = from + piece.text.length;
      if (piece.field && start === (backwards ? to : from)) {
        apply(text.current.slice(0, from) + text.current.slice(to), from);
        return true;
      }
      from = to;
    }
    return false;
  }

  function beforeInput(event: InputEvent) {
    const take = (action?: () => void) => {
      event.preventDefault();
      action?.();
    };
    switch (event.inputType) {
      case "insertParagraph":
      case "insertLineBreak":
        return take(multiline ? () => insert("\n") : undefined);
      case "historyUndo":
        return take(() => step(-1));
      case "historyRedo":
        return take(() => step(1));
      case "formatBold":
        return take(multiline ? () => wrap("*") : undefined);
      case "formatItalic":
        return take(multiline ? () => wrap("_") : undefined);
      case "deleteContentBackward":
      case "deleteContentForward":
        if (
          !event.isComposing &&
          removePart(event.inputType === "deleteContentBackward")
        )
          event.preventDefault();
        return;
      default:
        // Pasting is handled apart, as plain text.
        if (/^(format|insertFrom|deleteByDrag)/.test(event.inputType)) take();
    }
  }

  const latest = useRef({ beforeInput, selection, onSelect });
  useLayoutEffect(() => {
    latest.current = { beforeInput, selection, onSelect };
  });

  // A change from outside: another example, kind or an opened draft.
  useLayoutEffect(() => {
    const root = box.current!;
    if (composing.current) return;
    const changed = value !== text.current;
    const stale = [...root.querySelectorAll<HTMLElement>("[data-field]")].some(
      (chip) => chip.textContent !== show(chip.dataset.field!),
    );
    if (!changed && !stale && tidy(root, value)) return;
    const focused = root.contains(document.activeElement);
    const at = focused ? selection() : null;
    if (changed) {
      text.current = value;
      range.current = null;
      record(value, { start: value.length, end: value.length });
    }
    draw(value);
    if (at) placeCaret(root, at);
  });

  useEffect(() => {
    const root = box.current!;
    // React's onBeforeInput does not carry the browser's inputType.
    const before = (event: InputEvent) => latest.current.beforeInput(event);
    const selected = () => {
      if (document.activeElement !== root) return;
      latest.current.selection();
      latest.current.onSelect();
    };
    root.addEventListener("beforeinput", before);
    document.addEventListener("selectionchange", selected);
    return () => {
      root.removeEventListener("beforeinput", before);
      document.removeEventListener("selectionchange", selected);
    };
  }, []);

  useImperativeHandle(ref, () => ({ selection, apply }));

  return (
    <div
      ref={box}
      role="textbox"
      aria-label={label}
      aria-multiline={multiline}
      aria-disabled={disabled}
      aria-placeholder={placeholder}
      contentEditable={!disabled}
      suppressContentEditableWarning
      data-placeholder={value ? undefined : placeholder}
      className={cn(
        "cursor-text rounded-sm whitespace-pre-wrap outline-2 outline-offset-4 outline-transparent break-words hover:outline-sky-200 focus:outline-sky-600",
        "data-placeholder:before:pointer-events-none data-placeholder:before:float-left data-placeholder:before:h-0 data-placeholder:before:text-slate-500 data-placeholder:before:content-[attr(data-placeholder)]",
        className,
      )}
      onInput={typed}
      onCompositionStart={() => {
        composing.current = true;
      }}
      onCompositionEnd={() => {
        composing.current = false;
        typed();
      }}
      onKeyDown={(event) => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
        const key = event.key.toLowerCase();
        if (key !== "z" && key !== "y") return;
        event.preventDefault();
        step(key === "z" && !event.shiftKey ? -1 : 1);
      }}
      onPaste={(event) => {
        event.preventDefault();
        const pasted = event.clipboardData
          .getData("text/plain")
          .replace(/\r\n?/g, "\n")
          .replace(/[\t\u00a0]/g, " ");
        if (pasted) insert(multiline ? pasted : pasted.replaceAll("\n", " "));
      }}
      onDrop={(event) => event.preventDefault()}
      onClick={(event) => {
        const chip = (event.target as HTMLElement).closest<HTMLElement>(
          "[data-field]",
        );
        if (chip && !disabled) onPart(chip.dataset.field!);
      }}
    />
  );
}
