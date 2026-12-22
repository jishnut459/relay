"use client";
/* eslint-disable @next/next/no-img-element */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  Copy,
  Pencil,
  Trash2,
  Send,
  FileText,
  Image as ImageIcon,
  Upload,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import {
  insertQuickReply,
  matchingReplies,
  renderQuickReply,
  slashQuery,
  type QuickReply,
} from "@/lib/quick-replies";
import { isSendKey } from "@/lib/composer";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectItem } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from "@/components/ui/dialog";

type Draft = {
  id: string;
  name: string;
  body: string;
  media_id: string;
  content_type: string;
};
const empty: Draft = {
  id: "",
  name: "",
  body: "",
  media_id: "",
  content_type: "",
};

export function QuickReplyInput({
  base,
  request = api,
  value,
  onChange,
  onInsert,
  inputRef,
  note,
  readOnly,
  canManage,
  libraryOpen,
  onLibraryOpenChange,
  variables,
}: {
  base: string;
  request?: typeof api;
  value: string;
  onChange: (value: string) => void;
  onInsert: (text: string, media: string) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  note: boolean;
  readOnly: boolean;
  canManage: boolean;
  libraryOpen: boolean;
  onLibraryOpenChange: (value: boolean) => void;
  variables: Record<string, string>;
}) {
  const [replies, setReplies] = useState<QuickReply[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [range, setRange] = useState<ReturnType<typeof slashQuery>>(null);
  const [active, setActive] = useState(0);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("used");
  const [draft, setDraft] = useState<Draft | null>(null);
  const draftOriginal = useRef<Draft | null>(null);
  const [savedDrafts, setSavedDrafts] = useState<Record<string, Draft>>({});
  const [deleting, setDeleting] = useState<QuickReply | null>(null);
  const [saving, setSaving] = useState(false);
  const alive = useRef(false);
  const formGeneration = useRef(0);
  const formBody = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    setLoading(true);
    request<QuickReply[]>(`${base}/quick-replies`)
      .then((rows) => {
        if (current) {
          setReplies(rows);
          setError("");
        }
      })
      .catch((e) => {
        if (current) setError(e.message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [base, refresh, libraryOpen, request]);
  const suggestions = matchingReplies(replies, range?.query || "");
  const visible = !!range && !note && !readOnly && !libraryOpen;
  const highlighted = Math.min(active, Math.max(0, suggestions.length - 1));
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
  function edit(next: Draft) {
    formGeneration.current++;
    draftOriginal.current = next.id
      ? replies.find((reply) => reply.id === next.id) || next
      : empty;
    setDraft(savedDrafts[next.id || "new"] || next);
    setError("");
    setDeleting(null);
  }
  function close(open: boolean) {
    if (saving) return;
    rememberDraft();
    formGeneration.current++;
    setDraft(null);
    setDeleting(null);
    setError("");
    setSearch("");
    onLibraryOpenChange(open);
  }
  function rememberDraft() {
    if (
      draft &&
      (draft.name || draft.body || draft.media_id) &&
      (draft.name !== draftOriginal.current?.name ||
        draft.body !== draftOriginal.current?.body ||
        draft.media_id !== draftOriginal.current?.media_id)
    )
      setSavedDrafts((rows) => ({ ...rows, [draft.id || "new"]: draft }));
    else if (draft) forgetDraft(draft.id || "new");
  }
  function forgetDraft(key: string) {
    setSavedDrafts((rows) => {
      const next = { ...rows };
      delete next[key];
      return next;
    });
  }
  function pick(reply: QuickReply, fromSlash: boolean) {
    const rendered = renderQuickReply(reply.body, variables);
    if (rendered.missing.length) {
      setError(
        `This response needs values for ${rendered.missing.join(", ")}. Edit it in Quick replies before inserting.`,
      );
      return;
    }
    const result = insertQuickReply(
      value,
      rendered.text,
      fromSlash ? range : null,
    );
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
  async function save() {
    if (!draft || saving) return;
    setSaving(true);
    setError("");
    try {
      await request(
        `${base}/quick-replies${draft.id ? `/${draft.id}` : ""}`,
        draft.id ? "PUT" : "POST",
        { name: draft.name, body: draft.body, media_id: draft.media_id },
      );
      if (alive.current) {
        forgetDraft(draft.id || "new");
        setDraft(null);
        setRefresh((v) => v + 1);
      }
    } catch (e) {
      if (alive.current) setError((e as Error).message);
    } finally {
      if (alive.current) setSaving(false);
    }
  }
  async function remove() {
    if (!deleting || saving) return;
    setSaving(true);
    setError("");
    try {
      await request(`${base}/quick-replies/${deleting.id}`, "DELETE");
      if (alive.current) {
        forgetDraft(deleting.id);
        setDeleting(null);
        setRefresh((v) => v + 1);
      }
    } catch (e) {
      if (alive.current) setError((e as Error).message);
    } finally {
      if (alive.current) setSaving(false);
    }
  }
  const cards = matchingReplies(replies, search).sort((a, b) =>
    sort === "name"
      ? a.name.localeCompare(b.name)
      : b.use_count - a.use_count || a.name.localeCompare(b.name),
  );
  function attachment(reply: Pick<QuickReply, "media_id" | "content_type">) {
    if (!reply.media_id) return null;
    const url = `/api/v1${base}/media/${reply.media_id}`;
    return reply.content_type.startsWith("image/") ? (
      <img
        className="quick-response-image"
        src={url}
        alt="Quick response attachment"
      />
    ) : (
      <a
        className="quick-response-document"
        href={url}
        target="_blank"
        rel="noreferrer"
      >
        <FileText size={24} /> View document
      </a>
    );
  }
  return (
    <>
      <div className="quick-reply-editor">
        {visible && (
          <div
            className="quick-reply-suggestions"
            id="quick-reply-suggestions"
            role="listbox"
            aria-label="Quick replies"
            onMouseDown={(event) => event.preventDefault()}
          >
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
            visible && suggestions.length
              ? `quick-reply-${highlighted}`
              : undefined
          }
          placeholder={
            note
              ? "Leave a note for your teammates…"
              : "Type your message here or press / key for quick replies."
          }
          value={value}
          maxLength={4096}
          className={note ? "bg-amber-50" : ""}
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
              if (!suggestions.length || loading) {
                if (e.key === "Enter") e.preventDefault();
                return;
              }
              e.preventDefault();
              if (e.key === "ArrowDown")
                setActive((highlighted + 1) % suggestions.length);
              else if (e.key === "ArrowUp")
                setActive(
                  (highlighted + suggestions.length - 1) % suggestions.length,
                );
              else pick(suggestions[highlighted], true);
            } else if (
              isSendKey({
                key: e.key,
                shiftKey: e.shiftKey,
                isComposing: e.nativeEvent.isComposing,
                keyCode: e.keyCode,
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
            {!draft && !deleting && (
              <div className="quick-response-tools">
                <Select
                  aria-label="Sort quick responses"
                  value={sort}
                  onValueChange={setSort}
                >
                  <SelectItem value="used">Most Used</SelectItem>
                  <SelectItem value="name">Name</SelectItem>
                </Select>
                <Input
                  aria-label="Search quick responses"
                  placeholder="Search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {canManage && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => edit({ ...empty })}
                  >
                    Create
                  </Button>
                )}
              </div>
            )}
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
          {deleting ? (
            <div className="quick-response-confirm">
              <p>
                Delete “{deleting.name}”? Existing messages and drafts will be
                kept.
              </p>
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => setDeleting(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={saving}
                onClick={remove}
              >
                Delete response
              </Button>
            </div>
          ) : draft ? (
            <form
              className="quick-response-form"
              onSubmit={(e) => {
                e.preventDefault();
                e.stopPropagation();
                void save();
              }}
            >
              <div className="quick-response-fields">
                <label>
                  Name the Quick Response
                  <Input
                    autoFocus
                    aria-label="Name the Quick Response"
                    required
                    maxLength={120}
                    value={draft.name}
                    disabled={saving}
                    onChange={(e) =>
                      setDraft({ ...draft, name: e.target.value })
                    }
                  />
                </label>
                <label>
                  Enter your Quick Response
                  <Textarea
                    ref={formBody}
                    aria-label="Enter your Quick Response"
                    value={draft.body}
                    maxLength={4096}
                    disabled={saving}
                    onChange={(e) =>
                      setDraft({ ...draft, body: e.target.value })
                    }
                  />
                </label>
                <div className="quick-response-attachments">
                  <label className="quick-response-upload">
                    <Upload size={16} /> Add Image/Doc
                    <input
                      type="file"
                      aria-label="Quick response attachment"
                      accept="image/png,image/jpeg,application/pdf"
                      disabled={saving}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (!file) return;
                        if (file.size > 5 * 1024 * 1024) {
                          setError("Attachment must be at most 5 MiB");
                          return;
                        }
                        const generation = formGeneration.current;
                        setSaving(true);
                        setError("");
                        try {
                          const response = await fetch(`/api/v1${base}/media`, {
                            method: "POST",
                            headers: { "X-CSRF": "1" },
                            body: file,
                          });
                          const data = await response.json();
                          if (!response.ok)
                            throw new Error(data.detail || "Upload failed");
                          if (
                            alive.current &&
                            generation === formGeneration.current
                          )
                            setDraft((current) =>
                              current
                                ? {
                                    ...current,
                                    media_id: data.id,
                                    content_type: data.content_type,
                                  }
                                : null,
                            );
                        } catch (e) {
                          if (
                            alive.current &&
                            generation === formGeneration.current
                          )
                            setError((e as Error).message);
                        } finally {
                          if (alive.current) setSaving(false);
                        }
                      }}
                    />
                  </label>
                  <div className="quick-response-variables">
                    {[
                      ["Name", "name"],
                      ["Phone", "phone"],
                      ["Operator name", "operator.first_name"],
                    ].map(([label, token]) => (
                      <button
                        key={token}
                        type="button"
                        disabled={saving}
                        onClick={() => {
                          const input = formBody.current;
                          const start =
                            input?.selectionStart ?? draft.body.length;
                          const end = input?.selectionEnd ?? start;
                          const text = `{{${token}}}`;
                          setDraft({
                            ...draft,
                            body:
                              draft.body.slice(0, start) +
                              text +
                              draft.body.slice(end),
                          });
                          requestAnimationFrame(() => {
                            input?.focus();
                            input?.setSelectionRange(
                              start + text.length,
                              start + text.length,
                            );
                          });
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                {draft.media_id && (
                  <div className="quick-response-attached">
                    {attachment(draft)}
                    <button
                      type="button"
                      aria-label="Remove quick response attachment"
                      disabled={saving}
                      onClick={() =>
                        setDraft({ ...draft, media_id: "", content_type: "" })
                      }
                    >
                      <X size={16} /> Remove
                    </button>
                  </div>
                )}
                <div className="quick-response-guidance">
                  <p>Tip: Type {"{{name}}"} to insert the recipient’s name.</p>
                  <small>
                    PNG, JPEG or PDF, up to 5 MiB. Operator name uses the part
                    of your email before @.
                  </small>
                </div>
              </div>
              <div className="quick-response-form-footer">
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => {
                    rememberDraft();
                    formGeneration.current++;
                    setDraft(null);
                    setError("");
                  }}
                >
                  Back
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? "Saving…" : "Save"}
                </Button>
              </div>
            </form>
          ) : (
            <div className="quick-response-library">
              {Object.values(savedDrafts).map((saved) => (
                <div className="quick-response-resume" key={saved.id || "new"}>
                  <span>Unsaved: {saved.name || "New response"}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => edit(saved)}
                  >
                    Resume draft
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => forgetDraft(saved.id || "new")}
                  >
                    Discard draft
                  </Button>
                </div>
              ))}
              {loading ? (
                <p role="status">Loading quick responses…</p>
              ) : cards.length ? (
                <div className="quick-response-cards">
                  {cards.map((reply) => (
                    <article key={reply.id} className="quick-response-card">
                      <div className="quick-response-card-header">
                        <strong title={reply.name}>{reply.name}</strong>
                      </div>
                      <p>{reply.body}</p>
                      {attachment(reply)}
                      <div className="quick-response-card-footer">
                        {canManage && (
                          <div className="quick-response-card-actions">
                            <button
                              type="button"
                              aria-label={`Duplicate ${reply.name}`}
                              onClick={() =>
                                edit({
                                  ...reply,
                                  id: "",
                                  name: `${reply.name.slice(0, 113)} (copy)`,
                                })
                              }
                            >
                              <Copy size={15} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Edit ${reply.name}`}
                              onClick={() => edit({ ...reply })}
                            >
                              <Pencil size={15} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${reply.name}`}
                              onClick={() => {
                                setDeleting(reply);
                                setError("");
                              }}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          className="quick-response-insert"
                          aria-label={`Use ${reply.name}`}
                          onClick={() => pick(reply, false)}
                        >
                          <Send size={16} />
                          <span className="quick-response-use-label">
                            Use response
                          </span>
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="quick-response-empty">
                  {search
                    ? "No matching quick responses."
                    : canManage
                      ? "No quick responses yet. Click Create to save your first response."
                      : "No quick responses yet. Ask a workspace admin to create one."}
                </p>
              )}
              {error && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setRefresh((v) => v + 1)}
                >
                  Retry loading
                </Button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
