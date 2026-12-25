"use client";

import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import { InboxDialogContent } from "@/components/inbox-dialog";
import {
  startDraft,
  TemplateBuilder,
  type Draft,
} from "@/components/whatsapp-template-builder";
import {
  TemplateCardChat,
  TemplatePhone,
} from "@/components/whatsapp-template-bubble";
import { TemplateStart } from "@/components/whatsapp-template-start";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectItem } from "@/components/ui/select";
import { api, type Definition, type Template } from "@/lib/api";
import { languageLabel, templateMatches } from "@/lib/whatsapp-templates";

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
  deletable?: boolean;
};
type Library = {
  entries: LibraryEntry[];
  connected: boolean;
  simulated: boolean;
  media_headers?: boolean;
  catalog_error?: string;
};

function statusLabel(status: string) {
  return status
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/^./, (letter) => letter.toUpperCase());
}

function entryDefinition(entry: LibraryEntry): Definition {
  return {
    name: entry.name,
    language: entry.language,
    category: entry.category === "MARKETING" ? "MARKETING" : "UTILITY",
    header_format: entry.header_format,
    header_media_id: entry.sample_media_id,
    header: entry.header ?? "",
    body: entry.body,
    footer: entry.footer,
    buttons: entry.buttons ?? [],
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
  // The starting points replace the library, so each opens at its top.
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [choosing]);
  const [viewing, setViewing] = useState("");
  const [doomed, setDoomed] = useState<LibraryEntry | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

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

  function duplicate(entry: LibraryEntry) {
    let suffix = 2;
    let name: string;
    do {
      name = `${entry.name.slice(0, 490)}_v${suffix++}`;
    } while (
      entries.some(
        (item) => item.name === name && item.language === entry.language,
      )
    );
    setDraft(startDraft({ ...entryDefinition(entry), name }));
  }

  function editDraft(entry: LibraryEntry) {
    setDraft({
      id: entry.draft_id!,
      revision: entry.revision!,
      definition: entryDefinition(entry),
    });
  }

  async function remove(entry: LibraryEntry) {
    setDeleting(true);
    setDeleteError("");
    setNotice("");
    try {
      await api(
        `${base}/template-library/${encodeURIComponent(entry.id)}`,
        "DELETE",
      );
      setDoomed(null);
      setNotice("Template deleted.");
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : "Could not delete the template.",
      );
    } finally {
      setDeleting(false);
      refresh();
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

  const preview = (item: LibraryEntry) => ({
    headerFormat: item.header_format,
    mediaUrl: item.sample_media_id
      ? `/api/v1${base}/media/${item.sample_media_id}`
      : undefined,
    header: item.header,
    headerValue: item.examples?.[item.header_parameter],
    body: item.body,
    footer: item.footer,
    buttons: item.buttons,
    values: item.examples ?? {},
  });

  // Shared by the card and the detail dialog; an action closes the dialog first.
  function actions(item: LibraryEntry) {
    const act = (run: (entry: LibraryEntry) => void) => () => {
      setViewing("");
      run(item);
    };
    return (
      <>
        {item.editable && item.draft_id && (
          <Button variant="outline" size="sm" onClick={act(editDraft)}>
            Edit draft
          </Button>
        )}
        {!item.unsupported && item.name && (
          <Button variant="outline" size="sm" onClick={act(duplicate)}>
            Duplicate
          </Button>
        )}
        {item.deletable && (
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Delete"
            title="Delete"
            className="ml-auto"
            onClick={act((entry) => {
              setDeleteError("");
              setDoomed(entry);
            })}
          >
            <Trash2 />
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

  if (choosing)
    return (
      <TemplateStart
        onCancel={() => setChoosing(false)}
        onChoose={(definition) => {
          setChoosing(false);
          setNotice("");
          setDraft(startDraft(definition));
        }}
      />
    );

  return (
    <>
      {/* Stays in place while the cards scroll. */}
      <div className="z-15 -mx-2 space-y-4 bg-background px-2 py-3 sm:sticky sm:top-16 in-data-[screen=phone]:static!">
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
      </div>
      <section className="space-y-4">
        {library?.simulated && (
          <Badge variant="secondary">Simulated review and delivery</Badge>
        )}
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
          className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
          aria-label="Template library"
        >
          {matches.map((item) => {
            const note =
              (item.status === "REJECTED" && item.rejection) ||
              item.unsupported ||
              item.notice;
            return (
              <li key={entryKey(item)} className="min-w-0">
                <Card className="relative h-full gap-0 overflow-hidden p-0 hover:border-foreground/30 hover:shadow-md">
                  <div className="space-y-1 p-3">
                    <h2 className="font-semibold">
                      {/* The ::after overlay makes the whole card open the detail. */}
                      <button
                        type="button"
                        className="block w-full truncate text-left after:absolute after:inset-0 after:z-[1]"
                        onClick={() => setViewing(entryKey(item))}
                      >
                        {item.name || "Untitled draft"}
                      </button>
                    </h2>
                    <div className="flex items-center gap-2 overflow-hidden whitespace-nowrap">
                      {badges(item)}
                      {item.language && (
                        <span className="truncate text-xs text-muted-foreground">
                          {languageLabel(item.language)}
                        </span>
                      )}
                    </div>
                    {note && (
                      <p
                        className={`line-clamp-1 break-words text-sm ${item.status === "REJECTED" && item.rejection ? "text-red-700" : "text-muted-foreground"}`}
                      >
                        {note}
                      </p>
                    )}
                  </div>
                  <TemplateCardChat {...preview(item)} />
                  <div className="relative z-10 mt-auto flex min-h-14 flex-wrap gap-1.5 border-t p-3 max-sm:[&>button]:px-2 sm:gap-2">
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
                <TemplatePhone {...preview(viewed)} />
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
        {doomed && (
          <Dialog
            open
            onOpenChange={(open) => !open && !deleting && setDoomed(null)}
          >
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Delete template?</DialogTitle>
                <DialogDescription className="break-all">
                  {doomed.name || "Untitled draft"}
                  {doomed.language && `, ${languageLabel(doomed.language)}`}
                </DialogDescription>
              </DialogHeader>
              <p className="text-sm">
                {doomed.status === "DRAFT"
                  ? "This draft was never submitted and is removed from Relay."
                  : "Only this language is deleted. Meta does not let an approved name be used again for 30 days."}
              </p>
              {deleteError && (
                <p role="alert" className="text-sm text-red-700">
                  {deleteError}
                </p>
              )}
              <DialogFooter>
                <Button
                  variant="outline"
                  disabled={deleting}
                  onClick={() => setDoomed(null)}
                >
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  disabled={deleting}
                  onClick={() => void remove(doomed)}
                >
                  Delete template
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
        {draft && (
          <TemplateBuilder
            base={base}
            initial={draft}
            simulated={!!library?.simulated}
            mediaHeaders={!!library?.media_headers}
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
