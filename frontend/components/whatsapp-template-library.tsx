"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Plus, RefreshCw } from "lucide-react";
import { InboxDialogContent } from "@/components/inbox-dialog";
import { WhatsAppTemplatePreview } from "@/components/whatsapp-template-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectItem } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api, type Template } from "@/lib/api";
import {
  languageLabel,
  languages,
  templateFieldLabel,
  templateFields,
  templateMatches,
  templateValue,
} from "@/lib/whatsapp-templates";

type Definition = Pick<
  Template,
  "name" | "language" | "body" | "footer" | "parameter_format"
> & { examples: Record<string, string> };
type Draft = { id: string; revision: number; definition: Definition };
type LibraryEntry = Template & {
  id: string;
  draft_id?: string;
  revision?: number;
  examples?: Record<string, string>;
  status: string;
  rejection?: string;
  unsupported?: string;
  notice?: string;
  editable: boolean;
  can_retry: boolean;
};
type Library = {
  entries: LibraryEntry[];
  connected: boolean;
  simulated: boolean;
  catalog_error?: string;
};

const starters: Record<string, Partial<Definition>> = {
  "Order update": {
    name: "order_status_update",
    body: "Hi {{customer_name}}, your order {{order_number}} is on its way. We’ll let you know when it’s delivered.",
    examples: { customer_name: "Sam Rivera", order_number: "ORD-1042" },
  },
  "Appointment reminder": {
    name: "appointment_reminder",
    body: "Hi {{customer_name}}, this is a reminder about your appointment on {{appointment_date}}. Reply if you need to reschedule.",
    examples: {
      customer_name: "Sam Rivera",
      appointment_date: "Tuesday at 10 am",
    },
  },
  Blank: { name: "utility_update" },
};

function statusLabel(status: string) {
  return status
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/^./, (letter) => letter.toUpperCase());
}

function startDraft(definition: Partial<Definition> = {}): Draft {
  return {
    id: "",
    revision: 0,
    definition: {
      name: "",
      language: "en_US",
      body: "",
      footer: "",
      parameter_format: "NAMED",
      examples: {},
      ...definition,
    },
  };
}

function entryDefinition(entry: LibraryEntry): Definition {
  return {
    name: entry.name,
    language: entry.language,
    body: entry.body,
    footer: entry.footer,
    parameter_format: entry.parameter_format,
    examples: entry.examples ?? {},
  };
}

export function WhatsAppTemplateLibrary({
  base,
  header,
}: {
  base: string;
  header: (actions: ReactNode) => ReactNode;
}) {
  const [library, setLibrary] = useState<Library | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [retrying, setRetrying] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [viewing, setViewing] = useState("");

  function refresh() {
    setLoading(true);
    setRevision((count) => count + 1);
  }

  useEffect(() => {
    let current = true;
    api<Library>(`${base}/template-library`)
      .then((value) => {
        if (!current) return;
        setLibrary(value);
        setLoadError("");
      })
      .catch((err: Error) => {
        if (current) setLoadError(err.message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [base, revision]);

  const entries = library?.entries ?? [];
  const matches = entries.filter(
    (entry) =>
      templateMatches(entry, search) &&
      (!category || entry.category === category) &&
      (!status || entry.status === status),
  );
  const statusOptions = [...new Set(entries.map((entry) => entry.status))]
    .filter(Boolean)
    .sort();
  // Meta's three types, plus any other the provider reports.
  const categoryOptions = [
    ...new Set([
      "UTILITY",
      "MARKETING",
      "AUTHENTICATION",
      ...entries.map((entry) => entry.category),
    ]),
  ].filter(Boolean);

  function openDraft(entry: LibraryEntry) {
    if (entry.editable && entry.draft_id && entry.revision) {
      setDraft({
        id: entry.draft_id,
        revision: entry.revision,
        definition: entryDefinition(entry),
      });
    } else {
      const definition = entryDefinition(entry);
      let suffix = 2;
      let name: string;
      do {
        name = `${entry.name.slice(0, 490)}_v${suffix++}`;
      } while (
        entries.some(
          (item) => item.name === name && item.language === entry.language,
        )
      );
      setDraft(startDraft({ ...definition, name }));
    }
  }

  async function retry(entry: LibraryEntry) {
    setRetrying(entry.id);
    setNotice("");
    try {
      await api(`${base}/template-drafts/${entry.draft_id}/submit`, "POST", {
        revision: entry.revision,
        retry: true,
      });
      setNotice(
        library?.simulated
          ? "Simulated submission checked."
          : "Submission checked with Meta.",
      );
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : "Submission could not be checked.",
      );
    } finally {
      setRetrying("");
      refresh();
    }
  }

  const entryKey = (entry: LibraryEntry) =>
    entry.id || `${entry.name}:${entry.language}`;
  const viewed = entries.find((entry) => entryKey(entry) === viewing);

  function badges(item: LibraryEntry) {
    return (
      <div className="flex flex-wrap gap-2">
        <Badge variant="secondary">{statusLabel(item.status)}</Badge>
        {item.category && (
          <Badge variant="outline">{statusLabel(item.category)}</Badge>
        )}
      </div>
    );
  }

  // Shared by the card and the detail dialog; an action closes the dialog first.
  function actions(item: LibraryEntry) {
    const open = () => {
      setViewing("");
      openDraft(item);
    };
    return (
      <>
        {item.editable && (
          <Button variant="outline" size="sm" onClick={open}>
            Edit draft
          </Button>
        )}
        {item.status === "REJECTED" && !item.unsupported && (
          <Button variant="outline" size="sm" onClick={open}>
            Duplicate as draft
          </Button>
        )}
        {item.can_retry && (
          <Button
            size="sm"
            variant="outline"
            disabled={!!retrying}
            onClick={() => {
              setViewing("");
              void retry(item);
            }}
          >
            Check and retry
          </Button>
        )}
      </>
    );
  }

  const refreshLabel = library?.simulated
    ? "Refresh simulated catalog"
    : "Refresh from Meta";

  return (
    <>
      {header(
        <>
          <Button
            variant="outline"
            size="icon"
            aria-label={refreshLabel}
            title={refreshLabel}
            onClick={refresh}
            disabled={loading}
          >
            <RefreshCw size={16} />
          </Button>
          <Button onClick={() => setChoosing(true)}>
            <Plus size={16} /> New template
          </Button>
        </>,
      )}
      <section className="max-w-6xl space-y-4">
        {library?.simulated && (
          <Badge variant="secondary">Simulated review and delivery</Badge>
        )}
        <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_1fr_1fr]">
          <Input
            aria-label="Search template library"
            placeholder="Search by name or message"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select
            aria-label="Filter templates by type"
            value={category}
            onValueChange={setCategory}
          >
            <SelectItem value="">All types</SelectItem>
            {categoryOptions.map((item) => (
              <SelectItem key={item} value={item}>
                {statusLabel(item!)}
              </SelectItem>
            ))}
          </Select>
          <Select
            aria-label="Filter templates by status"
            value={status}
            onValueChange={setStatus}
          >
            <SelectItem value="">All statuses</SelectItem>
            {statusOptions.map((item) => (
              <SelectItem key={item} value={item}>
                {statusLabel(item)}
              </SelectItem>
            ))}
          </Select>
        </div>
        {loading && (
          <p role="status" className="text-sm">
            Loading template library…
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm">
            {notice}
          </p>
        )}
        {(loadError || library?.catalog_error) && (
          <p role="alert" className="text-sm text-red-700">
            {loadError || library?.catalog_error}
          </p>
        )}
        {!loading &&
          !matches.length &&
          !loadError &&
          !library?.catalog_error && (
            <p className="text-sm text-muted-foreground">
              {entries.length
                ? "No templates match your filters."
                : "Your template library is empty. Create a draft to get started."}
            </p>
          )}
        <ul
          className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
          aria-label="Template library"
        >
          {matches.map((item) => {
            const note =
              (item.status === "REJECTED" && item.rejection) ||
              item.unsupported ||
              item.notice;
            return (
              <li key={entryKey(item)} className="min-w-0">
                <Card className="relative h-72 gap-2 sm:h-64 overflow-hidden p-4 hover:border-foreground/30">
                  <h2 className="shrink-0 font-semibold">
                    {/* The ::after overlay makes the whole card open the detail. */}
                    <button
                      type="button"
                      className="block w-full truncate text-left after:absolute after:inset-0"
                      onClick={() => setViewing(entryKey(item))}
                    >
                      {item.name || "Untitled draft"}
                    </button>
                  </h2>
                  <div className="shrink-0">{badges(item)}</div>
                  {item.language && (
                    <p className="shrink-0 text-xs text-muted-foreground">
                      {languageLabel(item.language)}
                    </p>
                  )}
                  {item.body && (
                    <p className="line-clamp-3 shrink-0 whitespace-pre-wrap break-words text-sm">
                      {item.body}
                    </p>
                  )}
                  {note && (
                    <p
                      className={`line-clamp-1 shrink-0 break-words text-sm ${item.status === "REJECTED" && item.rejection ? "text-red-700" : "text-muted-foreground"}`}
                    >
                      {note}
                    </p>
                  )}
                  <div className="relative z-10 mt-auto flex shrink-0 flex-wrap gap-2 empty:hidden">
                    {actions(item)}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
        {viewed && (
          <Dialog open onOpenChange={(open) => !open && setViewing("")}>
            <InboxDialogContent className="sm:max-w-xl">
              <DialogHeader>
                <DialogTitle className="break-all">
                  {viewed.name || "Untitled draft"}
                </DialogTitle>
                <DialogDescription>
                  {viewed.language
                    ? languageLabel(viewed.language)
                    : "No language"}
                </DialogDescription>
              </DialogHeader>
              <div className="inbox-dialog-body space-y-3 text-sm">
                {badges(viewed)}
                <p className="whitespace-pre-wrap break-words">{viewed.body}</p>
                {viewed.footer && (
                  <p className="break-words text-xs text-muted-foreground">
                    {viewed.footer}
                  </p>
                )}
                {viewed.status === "REJECTED" && viewed.rejection && (
                  <p className="break-words text-red-700">{viewed.rejection}</p>
                )}
                {viewed.unsupported && (
                  <p className="text-muted-foreground">{viewed.unsupported}</p>
                )}
                {viewed.notice && (
                  <p className="text-muted-foreground">{viewed.notice}</p>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap justify-end gap-2 empty:hidden">
                {actions(viewed)}
              </div>
            </InboxDialogContent>
          </Dialog>
        )}
        {choosing && (
          <Dialog open onOpenChange={setChoosing}>
            <InboxDialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>New template</DialogTitle>
                <DialogDescription>Choose a starting point.</DialogDescription>
              </DialogHeader>
              <div className="inbox-dialog-body space-y-2">
                {Object.entries(starters).map(([label, definition]) => (
                  <Button
                    key={label}
                    variant="outline"
                    className="h-auto w-full min-w-0 flex-col items-start gap-1 py-3 text-left"
                    onClick={() => {
                      setChoosing(false);
                      setNotice("");
                      setDraft(startDraft(definition));
                    }}
                  >
                    <span>{label}</span>
                    <span className="block w-full truncate text-xs font-normal text-muted-foreground">
                      {definition.body ?? "Write your own message"}
                    </span>
                  </Button>
                ))}
              </div>
            </InboxDialogContent>
          </Dialog>
        )}
        {draft && (
          <TemplateEditor
            base={base}
            initial={draft}
            simulated={!!library?.simulated}
            connected={!!library?.connected}
            onClose={() => setDraft(null)}
            onSaved={(message) => {
              if (message) {
                setDraft(null);
                setNotice(message);
                setSearch("");
                setCategory("");
                setStatus("");
              }
              refresh();
            }}
          />
        )}
      </section>
    </>
  );
}

function TemplateEditor({
  base,
  initial,
  connected,
  simulated,
  onClose,
  onSaved,
}: {
  base: string;
  initial: Draft;
  connected: boolean;
  simulated: boolean;
  onClose: () => void;
  onSaved: (notice?: string) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [otherLanguage, setOtherLanguage] = useState(
    !Object.hasOwn(languages, initial.definition.language),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bodyInput = useRef<HTMLTextAreaElement>(null);
  const { definition } = draft;
  const fields = templateFields(definition.body);

  function edit(change: Partial<Definition>) {
    setDraft((current) => ({
      ...current,
      definition: { ...current.definition, ...change },
    }));
    setError("");
  }

  function addVariable() {
    let number = 1;
    const fieldName = () =>
      definition.parameter_format === "POSITIONAL"
        ? String(number)
        : number === 1
          ? "order_number"
          : number === 2
            ? "customer_name"
            : `detail_${"abcdefghijklmnopqrstuvwxyz"[number - 3]}`;
    while (fields.includes(fieldName())) number++;
    const field = fieldName();
    const start = bodyInput.current?.selectionStart ?? definition.body.length;
    const end = bodyInput.current?.selectionEnd ?? start;
    const token = `{{${field}}}`;
    edit({
      body:
        definition.body.slice(0, start) + token + definition.body.slice(end),
    });
    requestAnimationFrame(() =>
      document.getElementById(`template-example-${field}`)?.focus(),
    );
  }

  async function save(submit: boolean) {
    setBusy(true);
    setError("");
    try {
      const examples = Object.fromEntries(
        fields.map((field) => [
          field,
          templateValue(definition.examples, field),
        ]),
      );
      const path = `${base}/template-drafts`;
      const saved = await api<Draft>(
        draft.id ? `${path}/${draft.id}` : path,
        draft.id ? "PUT" : "POST",
        { ...definition, examples, revision: draft.revision },
      );
      setDraft(saved);
      if (submit) {
        try {
          await api(`${path}/${saved.id}/submit`, "POST", {
            revision: saved.revision,
          });
        } catch (err) {
          onSaved();
          throw err;
        }
      }
      onSaved(
        submit
          ? simulated
            ? "Submitted for simulated review."
            : "Submitted to Meta. Refresh the library to check review."
          : "Template draft saved.",
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save this draft.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <InboxDialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {initial.id
              ? "Edit WhatsApp template draft"
              : "Create WhatsApp template"}
          </DialogTitle>
          <DialogDescription>
            Utility messages must relate to a customer request or transaction.{" "}
            {simulated
              ? "Review is simulated."
              : "Meta reviews the template and assigns its category."}
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="inbox-dialog-body space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span>Template name</span>
              <Input
                value={definition.name}
                maxLength={512}
                disabled={busy}
                onChange={(e) => edit({ name: e.target.value })}
              />
              <span className="block text-xs text-muted-foreground">
                Lowercase letters, digits and underscores.
              </span>
            </label>
            <div className="space-y-1 text-sm">
              <label htmlFor="template-language">Language</label>
              <Select
                id="template-language"
                value={otherLanguage ? "other" : definition.language}
                disabled={busy}
                className="w-full"
                onValueChange={(language) => {
                  setOtherLanguage(language === "other");
                  edit({ language: language === "other" ? "" : language });
                }}
              >
                {Object.keys(languages).map((language) => (
                  <SelectItem key={language} value={language}>
                    {languageLabel(language)}
                  </SelectItem>
                ))}
                <SelectItem value="other">Other language code</SelectItem>
              </Select>
              {otherLanguage && (
                <Input
                  aria-label="Meta language code"
                  value={definition.language}
                  placeholder="e.g. zh_TW"
                  maxLength={16}
                  disabled={busy}
                  onChange={(e) => edit({ language: e.target.value })}
                />
              )}
            </div>
          </div>
          <label className="block space-y-1 text-sm">
            <span>Message body</span>
            <Textarea
              ref={bodyInput}
              rows={4}
              value={definition.body}
              maxLength={4096}
              disabled={busy}
              onChange={(e) => edit({ body: e.target.value })}
            />
          </label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || fields.length >= 20}
            onClick={addVariable}
          >
            Add variable
          </Button>
          {!!fields.length && (
            <div className="grid gap-3 sm:grid-cols-2">
              {fields.map((field) => (
                <label key={field} className="space-y-1 text-sm">
                  <span>Fictional example for {templateFieldLabel(field)}</span>
                  <Input
                    id={`template-example-${field}`}
                    value={templateValue(definition.examples, field)}
                    maxLength={1024}
                    disabled={busy}
                    onChange={(e) =>
                      edit({
                        examples: {
                          ...definition.examples,
                          [field]: e.target.value,
                        },
                      })
                    }
                  />
                </label>
              ))}
            </div>
          )}
          <label className="block space-y-1 text-sm">
            <span>Footer (optional)</span>
            <Input
              value={definition.footer}
              maxLength={120}
              disabled={busy}
              onChange={(e) => edit({ footer: e.target.value })}
            />
          </label>
          <WhatsAppTemplatePreview
            body={definition.body}
            footer={definition.footer}
            values={definition.examples}
          />
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void save(false)}
          >
            Save draft
          </Button>
          <Button disabled={busy || !connected} onClick={() => void save(true)}>
            {simulated ? "Submit for simulated review" : "Submit to Meta"}
          </Button>
        </div>
      </InboxDialogContent>
    </Dialog>
  );
}
