"use client";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { TemplatePhone } from "@/components/whatsapp-template-bubble";
import type { LibraryEntry } from "@/lib/api";
import {
  entryKey,
  hasCustomerName,
  languageName,
  plainName,
  plainWords,
  statusKind,
  statusText,
  valuesFor,
  type Row,
} from "@/lib/whatsapp-template-rows";

export type StageProps = {
  base: string;
  row: Row;
  entry: LibraryEntry;
  customer: string;
  onCustomer: (name: string) => void;
  onLanguage: (entry: LibraryEntry) => void;
};

function preview(base: string, entry: LibraryEntry, customer: string) {
  return {
    headerFormat: entry.header_format,
    mediaUrl: entry.sample_media_id
      ? `/api/v1${base}/media/${entry.sample_media_id}`
      : undefined,
    header: entry.header,
    body: entry.body,
    footer: entry.footer,
    buttons: entry.buttons,
    ...valuesFor(entry, customer),
  };
}

/** What Meta says about the template, and the category it charges for. */
export function TemplateStatus({ entry }: { entry: LibraryEntry }) {
  return (
    <div className="template-about">
      <p data-kind={statusKind(entry.status)}>{statusText(entry)}</p>
      {entry.category && (
        <Badge variant="outline">{plainWords(entry.category)}</Badge>
      )}
    </div>
  );
}

/** Whose name the message shows, and in which language. */
export function TemplateView({
  row,
  entry,
  customer,
  onCustomer,
  onLanguage,
}: Omit<StageProps, "base">) {
  const named = hasCustomerName(entry);
  if (!named && row.entries.length < 2) return null;
  return (
    <div className="template-view">
      {named && (
        <label>
          See it as
          <Input
            value={customer}
            maxLength={60}
            autoComplete="off"
            onChange={(e) => onCustomer(e.target.value)}
          />
        </label>
      )}
      {row.entries.length > 1 && (
        <div role="group" aria-label="Language" className="template-languages">
          {row.entries.map((item) => (
            <button
              key={entryKey(item)}
              type="button"
              aria-pressed={item === entry}
              onClick={() => onLanguage(item)}
            >
              {languageName(item.language)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The chosen message as a customer sees it. A preview only. */
export function TemplateStage(props: StageProps) {
  const { base, row, entry, customer } = props;
  return (
    <aside aria-label="Customer's phone" className="template-stage">
      <h2>{plainName(row.name)}</h2>
      <TemplateStatus entry={entry} />
      <TemplatePhone
        key={entryKey(entry)}
        fill
        {...preview(base, entry, customer)}
      />
      <TemplateView {...props} />
    </aside>
  );
}
