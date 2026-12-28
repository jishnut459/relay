"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Plus, RefreshCw, Search } from "lucide-react";
import { startDraft, type Draft } from "@/components/whatsapp-template-builder";
import { TemplateMaker } from "@/components/whatsapp-template-maker";
import {
  TemplateFilters,
  TemplateNames,
  type TemplateAction,
} from "@/components/whatsapp-template-names";
import {
  TemplateSheet,
  TemplateStage,
} from "@/components/whatsapp-template-stage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useScreen } from "@/components/use-screen";
import { api, type Definition, type LibraryEntry } from "@/lib/api";
import {
  entryKey,
  filterRows,
  firstEntry,
  rejectionText,
  selectionFor,
  shownEntry,
  statusCounts,
  templateRows,
  type Row,
  type StatusFilter,
} from "@/lib/whatsapp-template-rows";
import { languageLabel } from "@/lib/whatsapp-templates";

type Library = {
  entries: LibraryEntry[];
  connected: boolean;
  simulated: boolean;
  media_headers?: boolean;
  catalog_error?: string;
};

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
    purpose: entry.purpose,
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
  const [searching, setSearching] = useState(false);
  const [status, setStatus] = useState<StatusFilter>("");
  const [selected, setSelected] = useState("");
  const phone = useScreen() === "phone";
  const [sheet, setSheet] = useState(false);
  // A wider screen shows the message beside the list instead.
  if (sheet && !phone) setSheet(false);
  // Phones have no Approved filter, so it must not stay on unseen.
  if (phone && status === "approved") setStatus("");
  const searchOpen = !phone || searching || !!search;
  const [customer, setCustomer] = useState("Priya");
  /** The template being made. Without a draft, the questions come first. */
  const [making, setMaking] = useState<{
    draft?: Draft;
    reason?: string;
  } | null>(null);
  const [retrying, setRetrying] = useState("");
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
  const allRows = templateRows(entries);
  const rows = filterRows(allRows, search, status);
  const shown = shownEntry(rows, selected, status);
  const shownRow = shown && rows.find((row) => row.entries.includes(shown));

  function make(draft?: Draft, reason?: string) {
    setNotice("");
    setMaking({ draft, reason });
  }

  const nameTaken = (name: string, language: string) =>
    entries.some((item) => item.name === name && item.language === language);

  function nextVersion(name: string, language: string) {
    let suffix = 2;
    let next: string;
    do {
      next = `${name.slice(0, 490)}_v${suffix++}`;
    } while (nameTaken(next, language));
    return next;
  }

  function duplicate(entry: LibraryEntry, reason?: string) {
    const name = nextVersion(entry.name, entry.language);
    make(startDraft({ ...entryDefinition(entry), name }), reason);
  }

  function editDraft(entry: LibraryEntry) {
    make({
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

  function act(action: TemplateAction, entry: LibraryEntry) {
    setSheet(false);
    // The phone shows what the action is about.
    setSelected(entryKey(entry));
    switch (action) {
      case "fix":
        return duplicate(
          entry,
          rejectionText(entry.rejection || "No reason was given.").replace(
            /[^.!?]$/,
            "$&.",
          ),
        );
      case "edit":
        return editDraft(entry);
      case "retry":
        return void retry(entry);
      case "duplicate":
        return duplicate(entry);
      case "delete":
        setDeleteError("");
        setDoomed(entry);
    }
  }

  const stage = (row: Row, entry: LibraryEntry) => ({
    base,
    row,
    entry,
    customer,
    onCustomer: setCustomer,
    onLanguage: (item: LibraryEntry) => setSelected(entryKey(item)),
  });

  const refreshLabel = library?.simulated
    ? "Refresh simulated catalog"
    : "Refresh from Meta";

  return (
    <>
      <div className="template-library">
        <div className="min-w-0 space-y-4">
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
              {phone && (
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Search templates"
                  aria-expanded={searchOpen}
                  onClick={() => {
                    setSearch("");
                    setSearching(!searchOpen);
                  }}
                >
                  <Search size={16} />
                </Button>
              )}
              <Button
                size={phone ? "icon" : undefined}
                aria-label="New template"
                onClick={() => make()}
              >
                <Plus size={16} /> {!phone && "New template"}
              </Button>
            </>,
          )}
          {searchOpen && (
            <Input
              autoFocus={phone && searching}
              aria-label="Search templates"
              placeholder="Search templates"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          )}
          <TemplateFilters
            phone={phone}
            counts={statusCounts(allRows)}
            filter={status}
            onFilter={(next) => {
              setStatus(next);
              setSelected(selectionFor(allRows, selected, next));
            }}
          />
          {library?.simulated && (
            <Badge variant="secondary">Simulated review and delivery</Badge>
          )}
          {loading && (
            <p role="status" className="text-sm">
              Loading templates…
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
            !rows.length &&
            (entries.length > 0 || !(loadError || library?.catalog_error)) && (
              <p className="py-8 text-sm text-muted-foreground">
                {entries.length
                  ? "No templates match. Clear the search or choose All."
                  : "No templates yet. Create your first one with New template."}
              </p>
            )}
          <TemplateNames
            phone={phone}
            rows={rows}
            shown={shownRow?.key}
            busy={!!retrying}
            onSelect={(row) => {
              setSelected(entryKey(firstEntry(row, status) ?? row.lead));
              setSheet(phone);
            }}
            onAction={act}
          />
        </div>
        {shown &&
          shownRow &&
          (phone ? (
            <TemplateSheet
              {...stage(shownRow, shown)}
              open={sheet}
              busy={!!retrying}
              onClose={() => setSheet(false)}
              onAction={act}
            />
          ) : (
            <TemplateStage {...stage(shownRow, shown)} />
          ))}
      </div>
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
      {making && (
        <TemplateMaker
          base={base}
          initial={making.draft}
          reason={making.reason}
          simulated={!!library?.simulated}
          mediaHeaders={!!library?.media_headers}
          connected={!!library?.connected}
          freeName={({ name = "" }) =>
            name && nameTaken(name, "en_US") ? nextVersion(name, "en_US") : name
          }
          onClose={() => setMaking(null)}
          onSaved={(id, message) => {
            setSelected(id);
            if (message) {
              setMaking(null);
              setNotice(message);
              setSearch("");
              setStatus("");
            }
            refresh();
          }}
        />
      )}
    </>
  );
}
