"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { InboxDialogContent } from "@/components/inbox-dialog";
import {
  TemplateMessage,
  TemplatePhone,
} from "@/components/whatsapp-template-bubble";
import {
  actionLabels,
  menuActions,
  type TemplateAction,
} from "@/components/whatsapp-template-names";
import type { LibraryEntry } from "@/lib/api";
import {
  entryKey,
  hasCustomerName,
  languageName,
  plainName,
  plainWords,
  primaryAction,
  statusKind,
  statusText,
  valuesFor,
  type Row,
} from "@/lib/whatsapp-template-rows";

type StageProps = {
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
    place: entry.usual_place,
    header: entry.header,
    body: entry.body,
    footer: entry.footer,
    buttons: entry.buttons,
    ...valuesFor(entry, customer),
  };
}

/** What Meta says about the template, and the category it charges for. */
function TemplateStatus({ entry }: { entry: LibraryEntry }) {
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
function TemplateView({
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

/** The same message on a phone, sliding up over the list with its actions. */
export function TemplateSheet({
  open,
  busy,
  onClose,
  onAction,
  ...props
}: StageProps & {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onAction: (action: TemplateAction, entry: LibraryEntry) => void;
}) {
  const { base, row, entry, customer } = props;
  const next = primaryAction(entry);
  const actions: TemplateAction[] = [
    ...(next ? [next] : []),
    ...menuActions(entry),
  ];
  return (
    <Dialog ownAddress open={open} onOpenChange={(stay) => !stay && onClose()}>
      <InboxDialogContent side="bottom" className="template-sheet">
        <DialogHeader>
          <DialogTitle>{plainName(row.name)}</DialogTitle>
        </DialogHeader>
        {/* Takes the first focus, so the keyboard stays down until it is wanted. */}
        <div
          role="group"
          aria-label="Message"
          tabIndex={0}
          className="inbox-dialog-body space-y-3"
        >
          <TemplateStatus entry={entry} />
          <TemplateMessage {...preview(base, entry, customer)} />
        </div>
        <TemplateView {...props} />
        {actions.length > 0 && (
          <div className="template-sheet-actions">
            {actions.map((action) => (
              <Button
                key={action}
                variant={action === next ? "default" : "outline"}
                data-action={action}
                disabled={busy && action === "retry"}
                onClick={() => onAction(action, entry)}
              >
                {actionLabels[action]}
              </Button>
            ))}
          </div>
        )}
      </InboxDialogContent>
    </Dialog>
  );
}
