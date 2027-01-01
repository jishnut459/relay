"use client";

import { previewText } from "@/lib/media-text";
import { useState, type ReactNode } from "react";
import { Copy } from "lucide-react";
import type { ContactInsights, Conversation, Message } from "@/lib/api";
import { replyWindow } from "@/lib/reply-window";

const heading =
  "mb-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase";
const section = "border-t py-3.5";

const shortDate = (value: string) =>
  new Date(value).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });

function ordinal(n: number) {
  const tail = n % 100 > 10 && n % 100 < 14 ? 0 : n % 10;
  return `${n}${["th", "st", "nd", "rd"][tail] ?? "th"}`;
}

function duration(seconds: number) {
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}d`;
}

/** The customer panel: what needs doing now, then who this customer is. */
export function ContactDetails({
  conversation: c,
  insights,
  now,
  tagEditor,
  notes = [],
  onRemoveTag,
  onAddNote,
  busy = false,
}: {
  conversation: Conversation | undefined;
  insights?: ContactInsights;
  now: number;
  tagEditor?: ReactNode;
  notes?: Message[];
  onRemoveTag?: (tag: string) => void;
  onAddNote?: () => void;
  busy?: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [copied, setCopied] = useState(false);
  if (!c) return null;
  const waiting = c.status === "open" && c.last_message_direction === "inbound";
  const window = replyWindow(c.last_inbound, now);
  const [hours, minutes] = window.open
    ? window.label.split(":").map(Number)
    : [0, 0];
  const facts = insights
    ? [
        [ordinal(insights.times), "time getting in touch"],
        [
          insights.reply_seconds === null
            ? "—"
            : duration(insights.reply_seconds),
          "usual reply time",
        ],
        [String(insights.resolved), "chats resolved"],
        [insights.since ? shortDate(insights.since) : "—", "customer since"],
      ]
    : [];
  return (
    <div className="contact-overview">
      <div className="flex items-center gap-3 pb-3.5">
        <span className="customer-avatar size-10!">
          {c.name.slice(0, 2).toUpperCase()}
        </span>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold break-words">{c.name}</h3>
          <button
            type="button"
            className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground"
            aria-label={`Copy phone number +${c.phone}`}
            onClick={() =>
              void navigator.clipboard
                ?.writeText(`+${c.phone}`)
                .then(() => setCopied(true))
            }
          >
            +{c.phone}
            <Copy size={12} />
            <span aria-live="polite">{copied ? "Copied" : ""}</span>
          </button>
        </div>
      </div>
      {waiting && c.last_message_at && (
        <div className="mb-2 rounded-xl border border-amber-400 bg-amber-50 px-3 py-2.5">
          <p className="text-[13px] font-semibold">
            Waiting {duration((now - Date.parse(c.last_message_at)) / 1000)} for
            a reply
          </p>
          <p className="truncate text-xs text-muted-foreground">
            Last: “{previewText(c.preview)}”
          </p>
        </div>
      )}
      <div className="mb-3.5 rounded-xl border px-3 py-2.5">
        <p className="flex justify-between gap-2 text-xs">
          <span className="text-muted-foreground">Free reply window</span>
          <b>{window.open ? `${hours}h ${minutes}m left` : "Closed"}</b>
        </p>
        <div className="mt-2 h-1.5 rounded-full bg-muted" aria-hidden="true">
          <div
            className="h-1.5 rounded-full bg-foreground"
            style={{ width: `${((hours * 60 + minutes) / 1440) * 100}%` }}
          />
        </div>
        <p className="mt-1.5 text-[11px] text-muted-foreground">
          {window.open
            ? "After this, only approved templates can be sent."
            : "Only approved templates can be sent now."}
        </p>
      </div>
      {insights && (
        <section className={section} aria-label="This customer">
          <h4 className={heading}>This customer</h4>
          <dl className="grid grid-cols-2 gap-2">
            {facts.map(([value, label]) => (
              <div
                key={label}
                className="flex flex-col-reverse justify-end rounded-xl border px-2.5 py-2"
              >
                <dt className="text-[11px] text-muted-foreground">{label}</dt>
                <dd className="text-lg font-bold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          {insights.last_helped && (
            <p className="mt-2.5 flex justify-between gap-2 text-xs">
              <span className="text-muted-foreground">Last helped by</span>
              <span className="min-w-0 truncate font-medium">
                {insights.last_helped.name},{" "}
                {shortDate(insights.last_helped.at)}
              </span>
            </p>
          )}
        </section>
      )}
      <section className={section} aria-label="Tags">
        <h4 className={heading}>Tags</h4>
        <div className="flex flex-wrap gap-1.5">
          {c.tags.map((t) => (
            <button
              type="button"
              key={t}
              disabled={busy}
              aria-label={`Remove tag ${t}`}
              onClick={() => onRemoveTag?.(t)}
              className="cursor-pointer rounded-full border px-2 py-0.5 text-[11px]"
            >
              {t} ×
            </button>
          ))}
          {tagEditor && !adding && (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="cursor-pointer rounded-full border border-dashed border-input px-2 py-0.5 text-[11px] text-muted-foreground"
            >
              + Add tag
            </button>
          )}
        </div>
        {adding && tagEditor}
      </section>
      <section className={section} aria-label="Private notes">
        <h4 className={heading}>Private notes</h4>
        {notes.map((note) => (
          <div
            key={note.id}
            className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs"
          >
            <p className="break-words whitespace-pre-wrap">
              {note.body || "Attachment"}
            </p>
            <time
              className="text-[11px] text-muted-foreground"
              dateTime={note.created_at}
            >
              {shortDate(note.created_at)}
            </time>
          </div>
        ))}
        {onAddNote ? (
          <button
            type="button"
            onClick={onAddNote}
            className="cursor-pointer text-xs font-medium"
          >
            + Add note
          </button>
        ) : (
          !notes.length && (
            <p className="text-xs text-muted-foreground">No notes added yet</p>
          )
        )}
      </section>
    </div>
  );
}
