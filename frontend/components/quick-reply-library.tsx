"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Copy, Pencil, Trash2, Send, FileText, Upload, X } from "lucide-react";
import { api } from "@/lib/api";
import { sessionSignal } from "@/lib/session";
import { matchingReplies, type QuickReply } from "@/lib/quick-replies";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Loading, Spinner } from "@/components/ui/skeleton";
import { QuickReplyBones } from "@/components/loading";
import { Select, SelectItem } from "@/components/ui/select";

type Draft = {
  id: string;
  name: string;
  body: string;
  media_id: string;
  content_type: string;
};
export const emptyQuickReply: Draft = {
  id: "",
  name: "",
  body: "",
  media_id: "",
  content_type: "",
};

/** State lives in the caller, so unsaved drafts survive the popup closing. */
export function useQuickReplyLibrary({
  base,
  request = api,
  reload,
}: {
  base: string;
  request?: typeof api;
  reload?: unknown;
}) {
  const [replies, setReplies] = useState<QuickReply[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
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
  }, [base, refresh, reload, request]);
  function edit(next: Draft) {
    formGeneration.current++;
    draftOriginal.current = next.id
      ? replies.find((reply) => reply.id === next.id) || next
      : emptyQuickReply;
    setDraft(savedDrafts[next.id || "new"] || next);
    setError("");
    setDeleting(null);
  }
  function reset() {
    rememberDraft();
    formGeneration.current++;
    setDraft(null);
    setDeleting(null);
    setError("");
    setSearch("");
  }
  function back() {
    rememberDraft();
    formGeneration.current++;
    setDraft(null);
    setError("");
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
  return {
    base,
    replies,
    setReplies,
    loading,
    error,
    setError,
    setRefresh,
    search,
    setSearch,
    sort,
    setSort,
    draft,
    setDraft,
    savedDrafts,
    deleting,
    setDeleting,
    saving,
    setSaving,
    alive,
    formGeneration,
    formBody,
    edit,
    reset,
    back,
    forgetDraft,
    save,
    remove,
  };
}

type Library = ReturnType<typeof useQuickReplyLibrary>;

export function QuickReplyTools({
  library,
  canManage,
}: {
  library: Library;
  canManage: boolean;
}) {
  const { draft, deleting, sort, setSort, search, setSearch, edit } = library;
  return (
    <>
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
              onClick={() => edit({ ...emptyQuickReply })}
            >
              Create
            </Button>
          )}
        </div>
      )}
    </>
  );
}

/** Delete confirmation, form or list. Without `onUse` there is no insert action. */
export function QuickReplyBody({
  library,
  canManage,
  onUse,
}: {
  library: Library;
  canManage: boolean;
  onUse?: (reply: QuickReply) => void;
}) {
  const {
    base,
    replies,
    loading,
    error,
    setError,
    setRefresh,
    search,
    sort,
    draft,
    setDraft,
    savedDrafts,
    deleting,
    setDeleting,
    saving,
    setSaving,
    alive,
    formGeneration,
    formBody,
    edit,
    back,
    forgetDraft,
    save,
    remove,
  } = library;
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
      {deleting ? (
        <div className="quick-response-confirm">
          <p>
            Delete “{deleting.name}”? Existing messages and drafts will be kept.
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
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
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
                onChange={(e) => setDraft({ ...draft, body: e.target.value })}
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
                        signal: sessionSignal,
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
                      const start = input?.selectionStart ?? draft.body.length;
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
                PNG, JPEG or PDF, up to 5 MiB. Operator name uses the part of
                your email before @.
              </small>
            </div>
          </div>
          <div className="quick-response-form-footer">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={back}
            >
              Back
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Spinner />}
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
          {loading && !replies.length ? (
            <Loading label="Loading quick responses…">
              <QuickReplyBones />
            </Loading>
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
                    {onUse && (
                      <button
                        type="button"
                        className="quick-response-insert"
                        aria-label={`Use ${reply.name}`}
                        onClick={() => onUse(reply)}
                      >
                        <Send size={16} />
                        <span className="quick-response-use-label">
                          Use response
                        </span>
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : error ? null : (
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
    </>
  );
}
