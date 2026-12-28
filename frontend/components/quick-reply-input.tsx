"use client";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { FileText, Image as ImageIcon, X } from "lucide-react";
import { api, type Template } from "@/lib/api";
import type { useApprovedTemplates } from "@/components/use-approved-templates";
import { matchingChoices } from "@/lib/template-fills";
import {
  QuickReplyBody,
  QuickReplyTools,
  useQuickReplyLibrary,
} from "@/components/quick-reply-library";
import {
  insertQuickReply,
  matchingReplies,
  renderQuickReply,
  slashQuery,
  type QuickReply,
} from "@/lib/quick-replies";
import { isSendKey } from "@/lib/composer";
import { useScreen, useTouchKeyboard } from "@/components/use-screen";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from "@/components/ui/dialog";

/** Fits a text box to its text in browsers without `field-sizing: content`. */
function useFitText(
  input: RefObject<HTMLTextAreaElement | null>,
  text: string,
  enabled: boolean,
) {
  const fit = useCallback(() => {
    const box = input.current;
    const area = box?.parentElement;
    if (!box || !area || CSS.supports("field-sizing", "content")) return;
    // Held while measuring, or the messages above would lose their place.
    area.style.height = `${area.offsetHeight}px`;
    box.style.height = "0";
    const borders = box.offsetHeight - box.clientHeight;
    box.style.height = `${Math.min(box.scrollHeight + borders, 160)}px`;
    area.style.height = "";
  }, [input]);
  useLayoutEffect(() => {
    if (enabled) fit();
  }, [enabled, fit, text]);
  useLayoutEffect(() => {
    const box = input.current;
    if (!enabled || !box) return;
    let width = box.clientWidth;
    const observer = new ResizeObserver(() => {
      if (box.clientWidth === width) return;
      width = box.clientWidth;
      fit();
    });
    observer.observe(box);
    return () => {
      observer.disconnect();
      box.style.height = "";
    };
  }, [enabled, fit, input]);
}

/**
 * Pasting over a long text empties the box for a moment. Keeping its height until
 * the next frame stops the messages above from scrolling away from the latest.
 */
function useSteadyHeight(input: RefObject<HTMLTextAreaElement | null>) {
  useLayoutEffect(() => {
    const box = input.current;
    const area = box?.parentElement;
    if (!box || !area) return;
    const hold = () => {
      area.style.minHeight = `${area.offsetHeight}px`;
      requestAnimationFrame(() => (area.style.minHeight = ""));
    };
    box.addEventListener("beforeinput", hold);
    return () => box.removeEventListener("beforeinput", hold);
  }, [input]);
}

/** Reports where text is about to be entered, before the value changes. */
function useEditStart(
  input: RefObject<HTMLTextAreaElement | null>,
  onEditAt: (start: number) => void,
) {
  const latest = useRef(onEditAt);
  useLayoutEffect(() => {
    latest.current = onEditAt;
  });
  useLayoutEffect(() => {
    const box = input.current;
    if (!box) return;
    const report = () => latest.current(box.selectionStart);
    box.addEventListener("beforeinput", report);
    return () => box.removeEventListener("beforeinput", report);
  }, [input]);
}

export function QuickReplyInput({
  base,
  request = api,
  value,
  onChange,
  onEditAt,
  onInsert,
  inputRef,
  note,
  readOnly,
  canManage,
  libraryOpen,
  onLibraryOpenChange,
  variables,
  templates,
  onSlash,
  onTemplate,
}: {
  base: string;
  request?: typeof api;
  value: string;
  onChange: (value: string) => void;
  onEditAt: (start: number) => void;
  onInsert: (text: string, media: string) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  note: boolean;
  readOnly: boolean;
  canManage: boolean;
  libraryOpen: boolean;
  onLibraryOpenChange: (value: boolean) => void;
  variables: Record<string, string>;
  /** Also offered while a slash command is all there is in the box. */
  templates?: ReturnType<typeof useApprovedTemplates>;
  /** Reports whether templates are being offered, as they load only then. */
  onSlash: (offered: boolean) => void;
  onTemplate: (template: Template) => void;
}) {
  const touch = useTouchKeyboard();
  const screen = useScreen();
  useFitText(inputRef, value, screen !== "desktop");
  useSteadyHeight(inputRef);
  useEditStart(inputRef, onEditAt);
  const library = useQuickReplyLibrary({
    base,
    request,
    reload: libraryOpen,
  });
  const {
    replies,
    setReplies,
    loading,
    error,
    setError,
    setRefresh,
    draft,
    saving,
  } = library;
  const [range, setRange] = useState<ReturnType<typeof slashQuery>>(null);
  const [active, setActive] = useState(0);
  const alive = useRef(false);
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const suggestions = matchingReplies(replies, range?.query || "");
  const visible = !!range && !note && !readOnly && !libraryOpen;
  const offered =
    visible && !!templates && range.start === 0 && range.end === value.length;
  const choices =
    offered && !templates.loading
      ? matchingChoices(templates.choices, range.query)
      : [];
  // Quick replies come first, and the arrow keys go through both.
  const options = [
    ...(loading ? [] : suggestions).map((reply) => () => pick(reply, true)),
    ...choices.map(({ template }) => () => {
      setRange(null);
      onTemplate(template);
    }),
  ];
  const firstChoice = options.length - choices.length;
  const highlighted = Math.min(active, Math.max(0, options.length - 1));
  const reportSlash = useRef(onSlash);
  useLayoutEffect(() => {
    reportSlash.current = onSlash;
  });
  useEffect(() => reportSlash.current(offered), [offered]);
  useEffect(() => {
    if (visible)
      document
        .getElementById(`quick-reply-${highlighted}`)
        ?.scrollIntoView({ block: "nearest" });
  }, [highlighted, visible]);
  function updateRange(text: string, cursor: number) {
    setRange(slashQuery(text, cursor));
    setActive(0);
  }
  function close(open: boolean) {
    if (saving) return;
    library.reset();
    onLibraryOpenChange(open);
  }
  function pick(reply: QuickReply, fromSlash: boolean) {
    const rendered = renderQuickReply(reply.body, variables);
    if (rendered.missing.length) {
      setError(
        `This response needs values for ${rendered.missing.join(", ")}. Edit it in Quick replies before inserting.`,
      );
      return;
    }
    // Read again, as text sent meanwhile may have gone from before the slash.
    const slash = fromSlash
      ? slashQuery(value, inputRef.current!.selectionStart)
      : null;
    if (fromSlash && !slash) return setRange(null);
    const result = insertQuickReply(value, rendered.text, slash);
    if (new TextEncoder().encode(result.text).length > 4096) {
      setError(
        "This response would exceed the 4096-byte message limit. Shorten the draft first.",
      );
      return;
    }
    onInsert(result.text, reply.media_id);
    setRange(null);
    onLibraryOpenChange(false);
    setError("");
    setReplies((rows) =>
      rows.map((row) =>
        row.id === reply.id ? { ...row, use_count: row.use_count + 1 } : row,
      ),
    );
    // Usage counts measure insertions, never external delivery. Do not block a draft on analytics.
    void request(`${base}/quick-replies/${reply.id}/use`, "POST").catch(
      () => {},
    );
    requestAnimationFrame(() => {
      if (alive.current) {
        inputRef.current?.focus();
        inputRef.current?.setSelectionRange(result.cursor, result.cursor);
      }
    });
  }
  return (
    <>
      <div className="quick-reply-editor">
        {visible && (
          <div
            className="quick-reply-suggestions"
            id="quick-reply-suggestions"
            role="listbox"
            aria-label={
              offered ? "Quick replies and templates" : "Quick replies"
            }
            onMouseDown={(event) => event.preventDefault()}
          >
            {offered && <h3 aria-hidden="true">Quick replies</h3>}
            {loading ? (
              <p role="status">Loading quick replies…</p>
            ) : suggestions.length ? (
              suggestions.map((reply, index) => (
                <div
                  id={`quick-reply-${index}`}
                  key={reply.id}
                  role="option"
                  aria-selected={highlighted === index}
                  className={highlighted === index ? "active" : ""}
                  onPointerMove={() => setActive(index)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(reply, true)}
                  title={`/${reply.name} — ${reply.body || "Attachment"}`}
                >
                  <span className="quick-reply-name">/{reply.name}</span>
                  <span className="quick-reply-separator" aria-hidden="true">
                    -
                  </span>
                  {reply.media_id &&
                    (reply.content_type.startsWith("image/") ? (
                      <ImageIcon size={16} aria-label="Image" />
                    ) : (
                      <FileText size={16} aria-label="Document" />
                    ))}
                  <span className="quick-reply-preview">
                    {reply.body || "Attachment"}
                  </span>
                </div>
              ))
            ) : (
              <p>
                No quick replies{range?.query ? " match your search" : " yet"}.
                {canManage && (
                  <button
                    type="button"
                    onClick={() => {
                      setRange(null);
                      onLibraryOpenChange(true);
                    }}
                  >
                    Create a quick response
                  </button>
                )}
              </p>
            )}
            {offered && (
              <div role="group" aria-label="Templates">
                <h3 aria-hidden="true">Templates</h3>
                {choices.map(({ template, title, language }, index) => (
                  <div
                    id={`quick-reply-${firstChoice + index}`}
                    key={template.version}
                    role="option"
                    aria-selected={highlighted === firstChoice + index}
                    className={
                      highlighted === firstChoice + index ? "active" : ""
                    }
                    onPointerMove={() => setActive(firstChoice + index)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={options[firstChoice + index]}
                  >
                    <span className="template-option">
                      {title}
                      {language && (
                        <span className="template-choice-language">
                          {" "}
                          {language}
                        </span>
                      )}
                    </span>
                  </div>
                ))}
                {!choices.length && (
                  <p>
                    {templates.loading
                      ? "Loading templates…"
                      : templates.error ||
                        (range.query
                          ? "No templates match your search."
                          : "No approved templates yet.")}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
        <Textarea
          ref={inputRef}
          readOnly={readOnly}
          aria-label={note ? "Private note" : "Reply message"}
          aria-autocomplete={note || readOnly ? undefined : "list"}
          aria-controls={visible ? "quick-reply-suggestions" : undefined}
          aria-expanded={visible}
          aria-activedescendant={
            visible && options.length ? `quick-reply-${highlighted}` : undefined
          }
          placeholder={
            // One line on the narrowest phone.
            screen === "phone"
              ? note
                ? "Note for your team"
                : "Write a reply"
              : note
                ? "Note for your team. The customer will not see it."
                : "Type a message, or / for quick replies and templates"
          }
          value={value}
          maxLength={4096}
          enterKeyHint={touch ? "enter" : undefined}
          onChange={(e) => {
            onChange(e.target.value);
            updateRange(e.target.value, e.target.selectionStart);
            setError("");
          }}
          onClick={(e) => updateRange(value, e.currentTarget.selectionStart)}
          onBlur={() => setRange(null)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (
              visible &&
              !(e.key === "Enter" && e.shiftKey) &&
              ["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key)
            ) {
              if (e.key === "Escape") {
                e.preventDefault();
                setRange(null);
                return;
              }
              if (!options.length) {
                if (e.key === "Enter" && !touch) e.preventDefault();
                return;
              }
              e.preventDefault();
              if (e.key === "ArrowDown")
                setActive((highlighted + 1) % options.length);
              else if (e.key === "ArrowUp")
                setActive((highlighted + options.length - 1) % options.length);
              else options[highlighted]();
            } else if (
              isSendKey({
                key: e.key,
                shiftKey: e.shiftKey,
                isComposing: e.nativeEvent.isComposing,
                keyCode: e.keyCode,
                touch,
              })
            ) {
              e.preventDefault();
              if (!e.repeat) e.currentTarget.form?.requestSubmit();
            } else if (
              ["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)
            ) {
              const target = e.currentTarget;
              requestAnimationFrame(() => {
                if (alive.current)
                  updateRange(target.value, target.selectionStart);
              });
            }
          }}
        />
      </div>
      {!libraryOpen && error && (
        <p role="alert" className="quick-response-error">
          {error}{" "}
          <button type="button" onClick={() => setRefresh((v) => v + 1)}>
            Retry
          </button>
        </p>
      )}
      <Dialog open={libraryOpen} onOpenChange={close}>
        <DialogContent
          className="quick-response-dialog"
          showCloseButton={false}
          finalFocus={() => inputRef.current}
        >
          <div className="quick-response-header">
            <div className="quick-response-heading">
              <DialogTitle>
                {draft
                  ? draft.id
                    ? "Edit quick response"
                    : "Create a new quick response"
                  : "Use a Quick Response"}
              </DialogTitle>
              <DialogClose
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="quick-response-close"
                    aria-label="Close"
                    disabled={saving}
                  >
                    <X size={18} />
                  </Button>
                }
              />
            </div>
            <QuickReplyTools library={library} canManage={canManage} />
          </div>
          <DialogDescription className="sr-only">
            Saved responses for this workspace. Select a response to load it
            into the reply editor.
          </DialogDescription>
          {error && (
            <p role="alert" className="quick-response-error">
              {error}
            </p>
          )}
          <QuickReplyBody
            library={library}
            canManage={canManage}
            onUse={(reply) => pick(reply, false)}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
