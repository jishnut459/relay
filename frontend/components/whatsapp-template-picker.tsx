"use client";

import { formatted } from "@/components/whatsapp-text";
import { useEffect, useRef, useState } from "react";
import { InboxDialogContent } from "@/components/inbox-dialog";
import { WhatsAppTemplatePreview } from "@/components/whatsapp-template-preview";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, uploadMedia, type Template } from "@/lib/api";
import { headerFileProblem, headerFiles } from "@/lib/whatsapp-template-files";
import {
  contactNameFor,
  languageLabel,
  renderedTemplate,
  templateExtraFields,
  templateFieldLabel,
  templateMatches,
  templateValue,
  validTemplateValue,
} from "@/lib/whatsapp-templates";

export function WhatsAppTemplatePicker({
  base,
  request = api,
  open,
  onOpenChange,
  contactName,
  connected,
  blocked,
  onSend,
}: {
  base: string;
  request?: typeof api;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contactName: string;
  connected: boolean;
  blocked: boolean;
  onSend: (
    template: Template,
    values: Record<string, string>,
    key: string,
    extra: Record<string, string>,
    media?: string,
  ) => Promise<void>;
}) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [search, setSearch] = useState("");
  const [selection, setSelection] = useState<Template | null>(null);
  const [drafts, setDrafts] = useState<
    Record<
      string,
      {
        key: string;
        values: Record<string, string>;
        extra: Record<string, string>;
        media?: string;
      }
    >
  >({});
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const dialogTitle = useRef<HTMLHeadingElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLUListElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      (selection ? reviewHeading.current : searchInput.current)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open, selection]);

  useEffect(() => {
    if (!open || !connected) return;
    let current = true;
    setLoading(true);
    setCatalogError("");
    request<Template[]>(`${base}/templates`)
      .then((catalog) => {
        if (!current) return;
        setTemplates(catalog);
        if (
          selection &&
          !catalog.some((item) => item.version === selection.version)
        ) {
          setSelection(null);
          setError(
            "The selected template changed. Choose an approved template again.",
          );
        }
      })
      .catch((err: Error) => {
        if (!current) return;
        setTemplates([]);
        setCatalogError(err.message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
    // Opening the picker and explicit refresh both check the catalog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, open, connected, refresh, request]);

  const matches = templates.filter((item) => templateMatches(item, search));
  const draft = selection ? drafts[selection.version] : undefined;
  const values = draft?.values ?? {};
  const extra = draft?.extra ?? {};
  const extraFields = selection ? templateExtraFields(selection) : [];
  const rendered = selection ? renderedTemplate(selection, values, extra) : "";
  const media = draft?.media;
  const valid =
    (!selection?.header_format || !!media) &&
    selection?.parameters.every((field) =>
      validTemplateValue(templateValue(values, field)),
    ) &&
    extraFields.every(
      ({ key, max }) =>
        validTemplateValue(templateValue(extra, key)) &&
        [...templateValue(extra, key)].length <= max,
    ) &&
    new TextEncoder().encode(rendered).length <= 4096;
  const canSend =
    !!selection &&
    connected &&
    !loading &&
    !sending &&
    !uploading &&
    !blocked &&
    !catalogError &&
    valid;

  function select(template: Template) {
    const key = crypto.randomUUID();
    setDrafts((previous) =>
      previous[template.version]
        ? previous
        : {
            ...previous,
            [template.version]: { key, values: {}, extra: {} },
          },
    );
    dialogTitle.current?.focus();
    setSelection(template);
    setError("");
  }

  function changeValue(field: string, value: string) {
    if (!selection || !draft) return;
    setDrafts((previous) => ({
      ...previous,
      [selection.version]: {
        ...draft,
        values: { ...draft.values, [field]: value },
      },
    }));
    setError("");
  }

  function changeExtra(field: string, value: string) {
    if (!selection || !draft) return;
    setDrafts((previous) => ({
      ...previous,
      [selection.version]: {
        ...draft,
        extra: { ...draft.extra, [field]: value },
      },
    }));
    setError("");
  }

  function setMedia(version: string, id: string) {
    setDrafts((previous) => ({
      ...previous,
      [version]: { ...previous[version], media: id },
    }));
    setError("");
  }

  async function upload(file: File) {
    if (!selection?.header_format) return;
    const problem = headerFileProblem(selection.header_format, file);
    if (problem) return setError(problem);
    const { version } = selection;
    setUploading(true);
    setError("");
    try {
      const id =
        request === api
          ? await uploadMedia(base, file)
          : (await request<{ id: string }>(`${base}/media`, "POST", file)).id;
      setMedia(version, id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not upload.");
    } finally {
      setUploading(false);
    }
  }

  async function send() {
    if (!selection || !draft || !canSend) return;
    setSending(true);
    setError("");
    try {
      await onSend(selection, values, draft.key, extra, media);
      setDrafts((previous) => {
        const next = { ...previous };
        delete next[selection.version];
        return next;
      });
      setSelection(null);
      setSearch("");
      onOpenChange(false);
    } catch (cause) {
      const detail =
        cause instanceof Error
          ? cause.message
          : "Could not queue this template.";
      if (detail.includes("Template changed")) {
        setSelection(null);
        setRefresh((count) => count + 1);
      }
      setError(detail);
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!sending) onOpenChange(next);
      }}
    >
      <InboxDialogContent>
        <DialogHeader>
          <DialogTitle ref={dialogTitle} tabIndex={-1}>
            Choose a template
          </DialogTitle>
          <DialogDescription>
            Review an approved WhatsApp message for this conversation.
          </DialogDescription>
        </DialogHeader>
        {(catalogError || error) && (
          <p role="alert" className="text-sm text-red-700">
            {catalogError || error}
          </p>
        )}
        {!connected ? (
          <p className="text-sm">
            Connect WhatsApp to view approved templates.
          </p>
        ) : selection ? (
          <form
            className="inbox-dialog-form"
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            <div className="inbox-dialog-body space-y-3">
              <h3
                ref={reviewHeading}
                tabIndex={-1}
                className="break-all font-semibold"
              >
                {selection.name}
              </h3>
              <p className="text-sm text-muted-foreground">
                {languageLabel(selection.language)}
              </p>
              {selection.simulated && (
                <Badge variant="secondary">Simulated delivery</Badge>
              )}
              {selection.header_format && (
                <div className="space-y-1 text-sm">
                  <label className="block space-y-1">
                    <span>Header file</span>
                    <Input
                      key={selection.version}
                      type="file"
                      accept={headerFiles[selection.header_format].accept}
                      disabled={sending || uploading}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        if (file) void upload(file);
                      }}
                    />
                  </label>
                  <p className="text-xs text-muted-foreground" role="status">
                    {uploading
                      ? "Uploading…"
                      : media
                        ? media === selection.sample_media_id
                          ? "Using the sample file."
                          : "File attached."
                        : headerFiles[selection.header_format].hint}
                  </p>
                  {selection.sample_media_id && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={sending || uploading}
                      onClick={() =>
                        setMedia(selection.version, selection.sample_media_id!)
                      }
                    >
                      Use the sample file
                    </Button>
                  )}
                </div>
              )}
              {extraFields.map(({ key, label, max }) => (
                <label key={key} className="block space-y-1 text-sm">
                  <span>{label}</span>
                  <Input
                    required
                    maxLength={max}
                    value={templateValue(extra, key)}
                    disabled={sending}
                    onChange={(event) => changeExtra(key, event.target.value)}
                  />
                </label>
              ))}
              {selection.parameters.map((field) => {
                const suggested = contactNameFor(field, contactName);
                const label = templateFieldLabel(field);
                return (
                  <div key={field}>
                    <label className="block space-y-1 text-sm">
                      <span>{label}</span>
                      <Input
                        required
                        maxLength={1024}
                        value={templateValue(values, field)}
                        disabled={sending}
                        onChange={(event) =>
                          changeValue(field, event.target.value)
                        }
                      />
                    </label>
                    {suggested && (
                      <Button
                        type="button"
                        size="sm"
                        variant="link"
                        disabled={sending}
                        onClick={() => changeValue(field, suggested)}
                      >
                        Use contact name
                      </Button>
                    )}
                  </div>
                );
              })}
              <WhatsAppTemplatePreview
                headerFormat={selection.header_format}
                mediaUrl={media && `/api/v1${base}/media/${media}`}
                header={selection.header}
                headerValue={templateValue(extra, "header")}
                buttons={selection.buttons}
                body={selection.body}
                footer={selection.footer}
                values={values}
              />
              {blocked && (
                <p className="text-sm">
                  Resolve the earlier uncertain delivery before sending another
                  reply.
                </p>
              )}
              {catalogError && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setRefresh((count) => count + 1)}
                >
                  Refresh templates
                </Button>
              )}
            </div>
            <div className="flex shrink-0 flex-wrap justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={sending}
                onClick={() => {
                  dialogTitle.current?.focus();
                  setSelection(null);
                  setError("");
                }}
              >
                Back to templates
              </Button>
              <Button type="submit" disabled={!canSend}>
                {sending ? "Queueing…" : "Send template"}
              </Button>
            </div>
          </form>
        ) : (
          <>
            <Input
              ref={searchInput}
              type="search"
              aria-label="Search approved templates"
              placeholder="Search by name or message"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  results.current?.querySelector("button")?.focus();
                }
              }}
            />
            {loading ? (
              <p role="status" className="text-sm">
                Loading approved templates…
              </p>
            ) : catalogError && !templates.length ? (
              <Button
                variant="outline"
                onClick={() => setRefresh((count) => count + 1)}
              >
                Refresh templates
              </Button>
            ) : matches.length ? (
              <ul
                ref={results}
                className="inbox-dialog-body space-y-2"
                aria-label="Approved templates"
                onKeyDown={(event) => {
                  if (event.key !== "ArrowDown" && event.key !== "ArrowUp")
                    return;
                  const buttons = [
                    ...event.currentTarget.querySelectorAll("button"),
                  ];
                  const next =
                    buttons.indexOf(event.target as HTMLButtonElement) +
                    (event.key === "ArrowDown" ? 1 : -1);
                  event.preventDefault();
                  (
                    buttons[next] ??
                    (next < 0 ? searchInput.current : undefined)
                  )?.focus();
                }}
              >
                {matches.map((item) => (
                  <li key={item.version}>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-auto min-h-11 w-full flex-col items-start whitespace-normal p-3 text-left"
                      onClick={() => select(item)}
                    >
                      <span className="break-all">{item.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {languageLabel(item.language)}
                      </span>
                      <span className="line-clamp-2 text-xs font-normal">
                        {formatted(item.body)}
                      </span>
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                {search
                  ? "No approved templates match your search."
                  : "No approved templates are available."}
              </p>
            )}
          </>
        )}
      </InboxDialogContent>
    </Dialog>
  );
}
