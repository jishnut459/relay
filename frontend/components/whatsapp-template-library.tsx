"use client";

import { useEffect, useRef, useState } from "react";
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
  "Start from scratch": { name: "utility_update" },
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
  onBack,
}: {
  base: string;
  onBack: () => void;
}) {
  const [library, setLibrary] = useState<Library | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [language, setLanguage] = useState("");
  const [status, setStatus] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [retrying, setRetrying] = useState("");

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
      (!language || entry.language === language) &&
      (!status || entry.status === status),
  );
  const statusOptions = [...new Set(entries.map((entry) => entry.status))]
    .filter(Boolean)
    .sort();
  const languageOptions = [...new Set(entries.map((entry) => entry.language))]
    .filter(Boolean)
    .sort();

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

  return (
    <section className="max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="outline" onClick={onBack}>
          Back to workspace settings
        </Button>
        <Button variant="outline" onClick={refresh} disabled={loading}>
          {library?.simulated
            ? "Refresh simulated catalog"
            : "Refresh from Meta"}
        </Button>
      </div>
      {library?.simulated && (
        <Badge variant="secondary">Simulated review and delivery</Badge>
      )}
      <div className="flex flex-wrap gap-2" aria-label="Create template">
        {Object.entries(starters).map(([label, definition]) => (
          <Button
            key={label}
            variant={label === "Start from scratch" ? "default" : "outline"}
            onClick={() => {
              setNotice("");
              setDraft(startDraft(definition));
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_1fr_1fr]">
        <Input
          aria-label="Search template library"
          placeholder="Search by name or message"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select
          aria-label="Filter templates by language"
          value={language}
          onValueChange={setLanguage}
        >
          <SelectItem value="">All languages</SelectItem>
          {languageOptions.map((item) => (
            <SelectItem key={item} value={item}>
              {languageLabel(item)}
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
      {!loading && !matches.length && !loadError && !library?.catalog_error && (
        <p className="text-sm text-muted-foreground">
          {entries.length
            ? "No templates match your filters."
            : "Your template library is empty. Create a draft to get started."}
        </p>
      )}
      <ul className="space-y-3" aria-label="Template library">
        {matches.map((item) => (
          <li key={item.id || `${item.name}:${item.language}`}>
            <Card className="gap-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="break-all font-semibold">
                  {item.name || "Untitled draft"}
                </h2>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary">{statusLabel(item.status)}</Badge>
                  {item.category && (
                    <Badge variant="outline">
                      {statusLabel(item.category)}
                    </Badge>
                  )}
                </div>
              </div>
              {item.language && (
                <p className="text-xs text-muted-foreground">
                  {languageLabel(item.language)}
                </p>
              )}
              {item.body && (
                <p className="whitespace-pre-wrap break-words text-sm">
                  {item.body}
                </p>
              )}
              {item.footer && (
                <p className="text-xs text-muted-foreground">{item.footer}</p>
              )}
              {item.status === "REJECTED" && item.rejection && (
                <p className="break-words text-sm text-red-700">
                  {item.rejection}
                </p>
              )}
              {item.unsupported && (
                <p className="text-sm text-muted-foreground">
                  {item.unsupported}
                </p>
              )}
              {item.notice && (
                <p className="text-sm text-muted-foreground">{item.notice}</p>
              )}
              <div className="flex flex-wrap gap-2">
                {item.editable && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => openDraft(item)}
                  >
                    Edit draft
                  </Button>
                )}
                {item.status === "REJECTED" && !item.unsupported && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => openDraft(item)}
                  >
                    Duplicate as draft
                  </Button>
                )}
                {item.can_retry && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!!retrying}
                    onClick={() => void retry(item)}
                  >
                    Check and retry submission
                  </Button>
                )}
              </div>
            </Card>
          </li>
        ))}
      </ul>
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
              setLanguage("");
              setStatus("");
            }
            refresh();
          }}
        />
      )}
    </section>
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
