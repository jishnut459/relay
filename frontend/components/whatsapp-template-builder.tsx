"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Smile } from "lucide-react";
import { TemplateButtons } from "@/components/whatsapp-template-buttons";
import { WhatsAppTemplatePreview } from "@/components/whatsapp-template-preview";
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
import { Select, SelectItem } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  api,
  uploadMedia,
  type Definition,
  type HeaderFormat,
  type Purpose,
} from "@/lib/api";
import { purposes } from "@/lib/whatsapp-template-rows";
import { headerFileProblem, headerFiles } from "@/lib/whatsapp-template-files";
import {
  orderButtons,
  templateChecks,
  templateName,
} from "@/lib/whatsapp-template-checks";
import {
  languageLabel,
  languages,
  templateFieldLabel,
  templateFields,
  templateValue,
} from "@/lib/whatsapp-templates";

const EmojiPicker = dynamic(() => import("@/components/emoji-picker"), {
  ssr: false,
});

export type Draft = { id: string; revision: number; definition: Definition };

export function startDraft(definition: Partial<Definition> = {}): Draft {
  return {
    id: "",
    revision: 0,
    definition: {
      name: "",
      language: "en_US",
      category: "UTILITY",
      header: "",
      body: "",
      footer: "",
      buttons: [],
      parameter_format: "NAMED",
      examples: {},
      ...definition,
    },
  };
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="space-y-3 rounded-xl border bg-card p-4"
    >
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

export function TemplateBuilder({
  base,
  initial,
  connected,
  simulated,
  mediaHeaders,
  reason,
  onClose,
  onSaved,
}: {
  base: string;
  initial: Draft;
  connected: boolean;
  simulated: boolean;
  mediaHeaders: boolean;
  /** Why Meta rejected the template this one copies. */
  reason?: string;
  onClose: () => void;
  onSaved: (id: string, notice?: string) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [saved, setSaved] = useState(() => JSON.stringify(initial.definition));
  const [otherLanguage, setOtherLanguage] = useState(
    !Object.hasOwn(languages, initial.definition.language),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [emoji, setEmoji] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const bodyInput = useRef<HTMLTextAreaElement>(null);
  const { definition } = draft;
  const fields = templateFields(definition.body);
  const headerField = templateFields(definition.header)[0];
  const checks = templateChecks(definition);
  const blocked = checks.some((check) => check.level === "error");
  const dirty = JSON.stringify(definition) !== saved;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function edit(change: Partial<Definition>) {
    setDraft((current) => ({
      ...current,
      definition: { ...current.definition, ...change },
    }));
    setError("");
  }

  const sample = (key: string, value: string) =>
    edit({ examples: { ...definition.examples, [key]: value } });

  // Replaces the selected body text and keeps the caret in the message.
  function insert(before: string, after = "") {
    const input = bodyInput.current;
    const start = input?.selectionStart ?? definition.body.length;
    const end = input?.selectionEnd ?? start;
    edit({
      body:
        definition.body.slice(0, start) +
        before +
        definition.body.slice(start, end) +
        after +
        definition.body.slice(end),
    });
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(start + before.length, end + before.length);
    });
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
    insert(`{{${field}}}`);
    requestAnimationFrame(() =>
      document.getElementById(`template-example-${field}`)?.focus(),
    );
  }

  async function upload(file: File) {
    const problem = headerFileProblem(definition.header_format!, file);
    if (problem) return setError(problem);
    setBusy(true);
    setError("");
    try {
      edit({ header_media_id: await uploadMedia(base, file) });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload.");
    } finally {
      setBusy(false);
    }
  }

  function leave() {
    if (busy) return;
    if (dirty) setLeaving(true);
    else onClose();
  }

  async function save(submit: boolean) {
    setBusy(true);
    setError("");
    try {
      const examples = Object.fromEntries(
        [...fields, ...(headerField ? [`header:${headerField}`] : [])].map(
          (key) => [key, templateValue(definition.examples, key)],
        ),
      );
      const path = `${base}/template-drafts`;
      const result = await api<Draft>(
        draft.id ? `${path}/${draft.id}` : path,
        draft.id ? "PUT" : "POST",
        {
          ...definition,
          buttons: orderButtons(definition.buttons),
          examples,
          revision: draft.revision,
        },
      );
      setDraft({ ...draft, id: result.id, revision: result.revision });
      setSaved(JSON.stringify(definition));
      if (submit) {
        try {
          await api(`${path}/${result.id}/submit`, "POST", {
            revision: result.revision,
          });
        } catch (err) {
          onSaved(result.id);
          throw err;
        }
      }
      onSaved(
        result.id,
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
    <Dialog open onOpenChange={(open) => !open && leave()}>
      <DialogContent
        showCloseButton={false}
        className="safe-area flex h-dvh w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none border-0 sm:max-w-none"
      >
        <div className="flex shrink-0 flex-wrap items-center gap-3 border-b bg-card px-4 py-3">
          <Button variant="ghost" size="sm" disabled={busy} onClick={leave}>
            <ArrowLeft size={16} /> Back
          </Button>
          <DialogHeader className="min-w-0 flex-1 gap-1">
            <DialogTitle>
              {initial.id
                ? "Edit WhatsApp template draft"
                : "Create WhatsApp template"}
            </DialogTitle>
            <DialogDescription>
              {simulated
                ? "Review is simulated."
                : "Meta reviews the template before it can be sent."}
            </DialogDescription>
          </DialogHeader>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void save(false)}
          >
            Save draft
          </Button>
          <Button
            disabled={busy || !connected || blocked}
            onClick={() => void save(true)}
          >
            {simulated ? "Submit for simulated review" : "Submit to Meta"}
          </Button>
        </div>
        {error && (
          <p role="alert" className="shrink-0 px-4 py-2 text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="min-h-0 flex-1 overflow-auto">
          <div className="mx-auto grid max-w-5xl grid-cols-1 items-start gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0 space-y-4">
              {reason && (
                <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm break-words text-red-800">
                  Meta rejected the original: {reason} Change the wording, then
                  send this copy.
                </p>
              )}
              <Section title="Basics">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-sm">
                    <span>Template name</span>
                    <Input
                      value={definition.name}
                      maxLength={512}
                      disabled={busy}
                      onChange={(e) =>
                        edit({ name: templateName(e.target.value) })
                      }
                    />
                    <span className="block text-xs font-normal text-muted-foreground">
                      Lowercase letters, digits and underscores.
                    </span>
                  </label>
                  <div className="space-y-1 text-sm">
                    <label htmlFor="template-purpose">Purpose</label>
                    <Select
                      id="template-purpose"
                      value={definition.purpose ?? ""}
                      disabled={busy}
                      className="w-full"
                      onValueChange={(purpose) =>
                        edit({ purpose: (purpose as Purpose) || undefined })
                      }
                    >
                      <SelectItem value="">Other</SelectItem>
                      {Object.entries(purposes).map(([purpose, label]) => (
                        <SelectItem key={purpose} value={purpose}>
                          {label}
                        </SelectItem>
                      ))}
                    </Select>
                    <span className="block text-xs text-muted-foreground">
                      Groups your templates in Relay.
                    </span>
                  </div>
                  <div className="space-y-1 text-sm">
                    <label htmlFor="template-category">Category</label>
                    <Select
                      id="template-category"
                      value={definition.category}
                      disabled={busy}
                      className="w-full"
                      onValueChange={(category) =>
                        edit({
                          category: category as Definition["category"],
                        })
                      }
                    >
                      <SelectItem value="UTILITY">Utility</SelectItem>
                      <SelectItem value="MARKETING">Marketing</SelectItem>
                    </Select>
                    <span className="block text-xs text-muted-foreground">
                      {definition.category === "UTILITY"
                        ? "For a customer’s request or transaction."
                        : "For offers and news."}
                    </span>
                  </div>
                  <div className="space-y-1 text-sm">
                    <label htmlFor="template-language">Language</label>
                    <Select
                      id="template-language"
                      value={otherLanguage ? "other" : definition.language}
                      disabled={busy}
                      className="w-full"
                      onValueChange={(language) => {
                        setOtherLanguage(language === "other");
                        edit({
                          language: language === "other" ? "" : language,
                        });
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
              </Section>
              <Section title="Header">
                <div className="space-y-1 text-sm">
                  <label htmlFor="template-header-type">Header type</label>
                  <Select
                    id="template-header-type"
                    value={definition.header_format ?? "TEXT"}
                    disabled={busy}
                    className="w-full"
                    onValueChange={(format) =>
                      edit({
                        header_format:
                          format === "TEXT"
                            ? undefined
                            : (format as HeaderFormat),
                        header_media_id: undefined,
                        header: "",
                      })
                    }
                  >
                    <SelectItem value="TEXT">Text or none</SelectItem>
                    {Object.entries(headerFiles).map(([format, file]) => (
                      <SelectItem
                        key={format}
                        value={format}
                        disabled={!mediaHeaders}
                      >
                        {file.label}
                      </SelectItem>
                    ))}
                  </Select>
                  {!mediaHeaders && (
                    <span className="block text-xs text-muted-foreground">
                      File headers need the Meta app ID to be configured.
                    </span>
                  )}
                </div>
                {definition.header_format ? (
                  <label className="block space-y-1 text-sm">
                    <span>Sample file</span>
                    <Input
                      key={definition.header_format}
                      type="file"
                      accept={headerFiles[definition.header_format].accept}
                      disabled={busy}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void upload(file);
                      }}
                    />
                    <span className="block text-xs font-normal text-muted-foreground">
                      {headerFiles[definition.header_format].hint}
                      {definition.header_media_id && " Sample uploaded."}
                    </span>
                  </label>
                ) : (
                  <>
                    <label className="block space-y-1 text-sm">
                      <span>Header (optional)</span>
                      <Input
                        value={definition.header}
                        maxLength={60}
                        disabled={busy}
                        onChange={(e) => edit({ header: e.target.value })}
                      />
                    </label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy || !!headerField}
                      onClick={() =>
                        edit({
                          header: `${definition.header}{{${definition.parameter_format === "POSITIONAL" ? "1" : "topic"}}}`,
                        })
                      }
                    >
                      Add header variable
                    </Button>
                    {headerField && (
                      <label className="block space-y-1 text-sm">
                        <span>
                          Fictional example for header{" "}
                          {templateFieldLabel(headerField)}
                        </span>
                        <Input
                          value={templateValue(
                            definition.examples,
                            `header:${headerField}`,
                          )}
                          maxLength={1024}
                          disabled={busy}
                          onChange={(e) =>
                            sample(`header:${headerField}`, e.target.value)
                          }
                        />
                      </label>
                    )}
                  </>
                )}
              </Section>
              <Section title="Message">
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ["Bold", "*", "B", "font-bold"],
                      ["Italic", "_", "I", "italic"],
                      ["Strikethrough", "~", "S", "line-through"],
                    ] as const
                  ).map(([label, mark, letter, style]) => (
                    <Button
                      key={label}
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label={label}
                      title={label}
                      disabled={busy}
                      onClick={() => insert(mark, mark)}
                    >
                      <span className={style}>{letter}</span>
                    </Button>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Emoji"
                    aria-expanded={emoji}
                    disabled={busy}
                    onClick={() => setEmoji((open) => !open)}
                  >
                    <Smile size={16} />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy || fields.length >= 20}
                    onClick={addVariable}
                  >
                    Add variable
                  </Button>
                </div>
                {emoji && (
                  <EmojiPicker
                    onPick={(picked) => {
                      setEmoji(false);
                      insert(picked);
                    }}
                  />
                )}
                <label className="block space-y-1 text-sm">
                  <span>Message body</span>
                  <Textarea
                    ref={bodyInput}
                    rows={5}
                    value={definition.body}
                    maxLength={1024}
                    disabled={busy}
                    onChange={(e) => edit({ body: e.target.value })}
                  />
                  <span className="block text-right text-xs font-normal text-muted-foreground">
                    {[...definition.body].length}/1024
                  </span>
                </label>
                {!!fields.length && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {fields.map((field) => (
                      <label key={field} className="space-y-1 text-sm">
                        <span>
                          Fictional example for {templateFieldLabel(field)}
                        </span>
                        <Input
                          id={`template-example-${field}`}
                          value={templateValue(definition.examples, field)}
                          maxLength={1024}
                          disabled={busy}
                          onChange={(e) => sample(field, e.target.value)}
                        />
                      </label>
                    ))}
                  </div>
                )}
              </Section>
              <Section title="Footer">
                <label className="block space-y-1 text-sm">
                  <span>Footer (optional)</span>
                  <Input
                    value={definition.footer}
                    maxLength={60}
                    disabled={busy}
                    onChange={(e) => edit({ footer: e.target.value })}
                  />
                </label>
              </Section>
              <Section title="Buttons">
                <TemplateButtons
                  buttons={definition.buttons}
                  category={definition.category}
                  disabled={busy}
                  onChange={(buttons) => edit({ buttons })}
                />
              </Section>
            </div>
            <aside className="min-w-0 space-y-4 lg:sticky lg:top-4">
              <WhatsAppTemplatePreview
                headerFormat={definition.header_format}
                mediaUrl={
                  definition.header_media_id &&
                  `/api/v1${base}/media/${definition.header_media_id}`
                }
                header={definition.header}
                headerValue={templateValue(
                  definition.examples,
                  `header:${headerField}`,
                )}
                body={definition.body}
                footer={definition.footer}
                buttons={orderButtons(definition.buttons)}
                values={definition.examples}
              />
              <Section title="Before you submit">
                {checks.length ? (
                  <ul className="space-y-1 text-sm">
                    {checks.map((check) => (
                      <li
                        key={check.message}
                        className={
                          check.level === "error"
                            ? "text-red-700"
                            : "text-amber-700"
                        }
                      >
                        {check.message}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-green-700">Ready to submit.</p>
                )}
              </Section>
            </aside>
          </div>
        </div>
        <Dialog open={leaving} onOpenChange={setLeaving}>
          <DialogContent showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>Discard your changes?</DialogTitle>
              <DialogDescription>
                This template has changes that are not saved.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setLeaving(false)}>
                Keep editing
              </Button>
              <Button variant="destructive" onClick={onClose}>
                Discard
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}
