"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
  onLanguage: (entry: LibraryEntry) => void;
};

function preview(base: string, entry: LibraryEntry) {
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
    ...valuesFor(entry),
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

/** Which language the message shows. */
function TemplateView({ row, entry, onLanguage }: Omit<StageProps, "base">) {
  if (row.entries.length < 2) return null;
  return (
    <div className="template-view">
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
    </div>
  );
}

/** The chosen message as a customer sees it. A preview only. */
export function TemplateStage(props: StageProps) {
  const { base, row, entry } = props;
  return (
    <aside aria-label="Customer's phone" className="template-stage">
      <h2>{plainName(row.name)}</h2>
      <TemplateStatus entry={entry} />
      <TemplatePhone key={entryKey(entry)} fill {...preview(base, entry)} />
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
  const { base, row, entry } = props;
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
          <TemplateMessage {...preview(base, entry)} />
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
