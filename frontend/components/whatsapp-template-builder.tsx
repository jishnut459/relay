"use client";

import dynamic from "next/dynamic";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { Plus, Smile } from "lucide-react";
import {
  TemplateMessage,
  TemplatePhone,
} from "@/components/whatsapp-template-bubble";
import { ButtonRows } from "@/components/whatsapp-template-button-rows";
import {
  Field,
  RequiredNote,
  Section,
} from "@/components/whatsapp-template-fields";
import {
  MakerBar,
  MakerBody,
} from "@/components/whatsapp-template-maker-parts";
import { useScreen } from "@/components/use-screen";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/skeleton";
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
import {
  chosenWords,
  formatOf,
  nextVariable,
  samplePrefix,
  tidy,
  tidyCaret,
  type TextPart,
} from "@/lib/template-editing";
import { purposes } from "@/lib/whatsapp-template-rows";
import {
  headerFileProblem,
  headerFiles,
  isFile,
} from "@/lib/whatsapp-template-files";
import {
  desktopHidden,
  orderButtons,
  templateChecks,
  templateName,
  type Check,
} from "@/lib/whatsapp-template-checks";
import {
  languageLabel,
  languages,
  placeFields,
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

const parts = ["header", "body"] as const;

const mediaChoices: Record<HeaderFormat, string> = {
  IMAGE: "Image",
  VIDEO: "Video",
  DOCUMENT: "Document",
  LOCATION: "Location",
};

const styles = [
  ["Bold", "*", "B", "font-bold"],
  ["Italic", "_", "I", "italic"],
  ["Strikethrough", "~", "S", "line-through"],
] as const;

const problemKey = ({ field, message }: Check) => `${field}: ${message}`;

/** Types into a field, as one step that Undo can take back. */
function typeInto(
  element: HTMLInputElement | HTMLTextAreaElement,
  text: string,
  start: number,
  end: number,
) {
  element.focus();
  element.setSelectionRange(start, end);
  if (document.execCommand("insertText", false, text)) return;
  element.setRangeText(text, start, end, "end");
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

export function TemplateBuilder({
  base,
  initial,
  connected,
  simulated,
  mediaHeaders,
  reason,
  leaveRef,
  onHold,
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
  /** Asks to leave, for ways out that this screen does not draw. */
  leaveRef: RefObject<(() => void) | null>;
  /** Whether leaving now would lose or interrupt something. */
  onHold: (hold: boolean) => void;
  onClose: () => void;
  onSaved: (id: string, notice?: string) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const { definition } = draft;
  const [saved, setSaved] = useState(() => JSON.stringify(definition));
  const [otherLanguage, setOtherLanguage] = useState(
    !Object.hasOwn(languages, definition.language),
  );
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState<"draft" | "review" | null>(null);
  const [error, setError] = useState("");
  const [hint, setHint] = useState("");
  const [emoji, setEmoji] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // What the last Submit found. A fixed problem goes at once, and a new one
  // waits for the next Submit.
  const [found, setFound] = useState<string[]>([]);
  const phone = useScreen() === "phone";
  const header = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLTextAreaElement>(null);
  // A field nobody has been in reports a caret at its start.
  const visited = useRef(new Set<Element>());
  const picked = useRef("");
  const form = useRef<HTMLDivElement>(null);
  const format = definition.header_format;
  const place = definition.usual_place ?? {};
  const checks = templateChecks(definition);
  const problems = checks.filter(
    (check) => check.level === "error" && found.includes(problemKey(check)),
  );
  const errorsOf = (field: string) =>
    problems.filter((check) => check.field === field).map((c) => c.message);
  const promotional = checks.some(({ level }) => level === "warning");
  const dirty = JSON.stringify(definition) !== saved;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const hold = dirty || busy;
  useLayoutEffect(() => {
    onHold(hold);
    return () => onHold(false);
  }, [hold, onHold]);

  function leave() {
    if (busy) return;
    if (dirty) setLeaving(true);
    else onClose();
  }
  useLayoutEffect(() => {
    leaveRef.current = leave;
    return () => {
      leaveRef.current = null;
    };
  });

  function edit(change: Partial<Definition>) {
    setDraft((current) => ({
      ...current,
      definition: { ...current.definition, ...change },
    }));
    setError("");
    setHint("");
  }

  const setExample = (key: string, value: string) =>
    setDraft((current) => ({
      ...current,
      definition: {
        ...current.definition,
        examples: { ...current.definition.examples, [key]: value },
      },
    }));

  /** Numbers the variables in order once someone is done with a text. */
  function tidyUp(element: HTMLInputElement | HTMLTextAreaElement) {
    const next = tidy(definition);
    if (next === definition) return;
    const caret = tidyCaret(element.value, element.selectionStart ?? 0);
    flushSync(() => setDraft({ ...draft, definition: next }));
    element.setSelectionRange(caret, caret);
  }

  function selected(element: HTMLInputElement | HTMLTextAreaElement) {
    const end = element.value.length;
    return visited.current.has(element)
      ? chosenWords(
          element.value,
          element.selectionStart ?? end,
          element.selectionEnd ?? end,
        )
      : { start: end, end, words: "" };
  }

  function addVariable(part: TextPart) {
    const element = (part === "header" ? header : body).current!;
    const { start, end, words } = selected(element);
    const field = nextVariable(definition, part);
    typeInto(element, `{{${field}}}`, start, end);
    // Words that were chosen become the sample. An old one never comes back.
    setExample(
      samplePrefix[part] + field,
      /[{}\r\n\t]/.test(words) ? "" : words,
    );
  }

  function style(mark: string) {
    const element = body.current!;
    const { start, end, words } = selected(element);
    if (!words) {
      setHint("Select the words to style first.");
      return element.focus();
    }
    typeInto(element, mark + words + mark, start, end);
  }

  function chooseMedia(next: string) {
    if (next === (format ?? "")) return;
    edit({
      header: "",
      header_media_id: undefined,
      header_format: (next as HeaderFormat) || undefined,
      usual_place: undefined,
    });
  }

  function jump() {
    const first = form.current?.querySelector<HTMLElement>(
      '[aria-invalid="true"]',
    );
    first?.scrollIntoView({ block: "center" });
    first?.focus({ preventScroll: true });
  }

  function submit() {
    const errors = checks.filter(({ level }) => level === "error");
    flushSync(() => {
      setFound(errors.map(problemKey));
      setHint("");
    });
    if (errors.length) jump();
    else void save(true);
  }

  async function upload(file: File) {
    if (!isFile(format)) return;
    const problem = headerFileProblem(format, file);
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

  async function save(submit: boolean) {
    setBusy(true);
    setSaving(submit ? "review" : "draft");
    setError("");
    try {
      const examples = Object.fromEntries(
        parts.flatMap((part) =>
          templateFields(definition[part]).map((field) => {
            const key = samplePrefix[part] + field;
            return [key, templateValue(definition.examples, key)];
          }),
        ),
      );
      const path = `${base}/template-drafts`;
      const result = await api<Draft>(
        draft.id ? `${path}/${draft.id}` : path,
        draft.id ? "PUT" : "POST",
        {
          ...definition,
          buttons: orderButtons(definition.buttons),
          parameter_format: formatOf(definition),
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
      setSaving(null);
    }
  }

  const mediaUrl =
    definition.header_media_id &&
    `/api/v1${base}/media/${definition.header_media_id}`;
  const headerField = templateFields(definition.header)[0];
  const preview = {
    headerFormat: format,
    mediaUrl,
    place,
    header: definition.header,
    headerValue:
      headerField &&
      templateValue(definition.examples, `header:${headerField}`),
    body: definition.body,
    footer: definition.footer,
    buttons: orderButtons(definition.buttons),
    values: definition.examples,
  };

  // Keeps the caret in the text while a control beside it is pressed.
  const keepCaret = {
    onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
  };
  const addVariableTo = (part: TextPart) => (
    <Button
      variant="ghost"
      size="sm"
      className="font-semibold"
      aria-label={`Add variable to ${part}`}
      disabled={
        busy ||
        (part === "header" && templateFields(definition.header).length > 0)
      }
      {...keepCaret}
      onClick={() => addVariable(part)}
    >
      <Plus size={14} /> Add variable
    </Button>
  );
  const samples = parts
    .map((part) => ({ part, fields: templateFields(definition[part]) }))
    .filter(({ fields }) => fields.length > 0);

  return (
    <>
      <MakerBar
        title={initial.id ? "Edit template" : "Create template"}
        disabled={busy}
        onBack={leave}
      />
      <MakerBody
        message={
          phone ? (
            <TemplateMessage {...preview} />
          ) : (
            <TemplatePhone fill {...preview} />
          )
        }
      >
        <div ref={form} className="space-y-4">
          {reason && (
            <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm break-words text-red-800">
              Meta rejected the original: {reason} Change the wording, then
              submit this copy.
            </p>
          )}
          <RequiredNote />
          <Section title="Template name and language">
            <Field
              label="Template name"
              required
              length={definition.name.length}
              limit={512}
              errors={errorsOf("name")}
            >
              {(control) => (
                <Input
                  {...control}
                  aria-required
                  value={definition.name}
                  maxLength={512}
                  placeholder="order_confirmed"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  disabled={busy}
                  onChange={(e) => {
                    // A keyboard still composing a word must not be interrupted.
                    const { isComposing } = e.nativeEvent as InputEvent;
                    const { value, selectionStart } = e.target;
                    const name = isComposing ? value : templateName(value);
                    flushSync(() => edit({ name }));
                    if (!isComposing)
                      e.target.setSelectionRange(
                        selectionStart,
                        selectionStart,
                      );
                  }}
                  onCompositionEnd={(e) =>
                    edit({ name: templateName(e.currentTarget.value) })
                  }
                />
              )}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Category"
                required
                hint={
                  definition.category === "UTILITY"
                    ? "For a customer’s request or transaction."
                    : "For offers and news."
                }
              >
                {(control) => (
                  <Select
                    {...control}
                    value={definition.category}
                    disabled={busy}
                    className="w-full"
                    onValueChange={(category) =>
                      edit({ category: category as Definition["category"] })
                    }
                  >
                    <SelectItem value="UTILITY">Utility</SelectItem>
                    <SelectItem value="MARKETING">Marketing</SelectItem>
                  </Select>
                )}
              </Field>
              <div className="space-y-2">
                <Field label="Language" required>
                  {(control) => (
                    <Select
                      {...control}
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
                  )}
                </Field>
                {otherLanguage && (
                  <Field
                    label="Meta language code"
                    required
                    errors={errorsOf("language")}
                  >
                    {(control) => (
                      <Input
                        {...control}
                        aria-required
                        value={definition.language}
                        placeholder="zh_TW"
                        maxLength={16}
                        disabled={busy}
                        onChange={(e) => edit({ language: e.target.value })}
                      />
                    )}
                  </Field>
                )}
              </div>
              <Field label="Group" hint="Only your team sees this.">
                {(control) => (
                  <Select
                    {...control}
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
                )}
              </Field>
            </div>
            {promotional && (
              <div className="space-y-2 rounded-xl bg-amber-100 p-4 text-sm text-amber-950">
                <p>
                  <strong className="block">This reads like an offer</strong>
                  Meta may treat it as Marketing, which can change what you pay.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => edit({ category: "MARKETING" })}
                >
                  Make it Marketing
                </Button>
              </div>
            )}
          </Section>
          <Section
            title="Content"
            hint="Add a header, body and footer for your template."
          >
            <Field
              label="Media sample"
              hint={
                !mediaHeaders && "Files need the Meta app ID to be configured."
              }
            >
              {(control) => (
                <Select
                  {...control}
                  value={format ?? ""}
                  disabled={busy}
                  className="w-full"
                  onValueChange={chooseMedia}
                >
                  <SelectItem value="">None</SelectItem>
                  {(Object.keys(mediaChoices) as HeaderFormat[]).map((item) => (
                    <SelectItem
                      key={item}
                      value={item}
                      disabled={
                        !mediaHeaders && isFile(item) && item !== format
                      }
                    >
                      {mediaChoices[item]}
                    </SelectItem>
                  ))}
                </Select>
              )}
            </Field>
            {isFile(format) && (
              <Field
                label="Sample file"
                required
                errors={errorsOf("file")}
                hint={headerFiles[format].hint}
              >
                {(control) => (
                  <div className="relative rounded-md border border-dashed border-slate-400 p-4 text-center focus-within:outline-2 focus-within:outline-ring hover:bg-accent/40 has-aria-invalid:border-destructive">
                    {mediaUrl
                      ? "Change the sample file"
                      : "Choose a sample file"}
                    <input
                      {...control}
                      key={format}
                      type="file"
                      aria-required
                      className="absolute inset-0 cursor-pointer opacity-0"
                      accept={headerFiles[format].accept}
                      disabled={busy}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) void upload(file);
                      }}
                    />
                  </div>
                )}
              </Field>
            )}
            {format === "LOCATION" && (
              <fieldset className="grid gap-4 rounded-lg border p-3">
                <legend className="px-1 text-sm font-medium">
                  Usual place
                  <span className="font-normal text-muted-foreground">
                    {" "}
                    · Optional
                  </span>
                </legend>
                <p className="text-sm text-muted-foreground">
                  Your team chooses the place each time they send. Save your
                  shop here and Relay fills it in for them. Meta does not get
                  it.
                </p>
                {placeFields.map(({ key, label, max }) => (
                  <Field
                    key={key}
                    label={label}
                    errors={errorsOf(key)}
                    hint={
                      key === "location.position" &&
                      "In Google Maps, right-click the place, or touch and hold it on a phone. Then copy the two numbers."
                    }
                  >
                    {(control) => (
                      <Input
                        {...control}
                        value={templateValue(place, key)}
                        maxLength={max}
                        placeholder={
                          {
                            "location.name": "Relay Bakes",
                            "location.address": "MG Road, Kochi",
                          }[key] ?? "9.9312, 76.2673"
                        }
                        disabled={busy}
                        onChange={(e) =>
                          edit({
                            usual_place: { ...place, [key]: e.target.value },
                          })
                        }
                      />
                    )}
                  </Field>
                ))}
              </fieldset>
            )}
            {!format && (
              <Field
                label="Header"
                length={[...definition.header].length}
                limit={60}
                errors={errorsOf("header")}
              >
                {(control) => (
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      {...control}
                      ref={header}
                      className="min-w-48 flex-1"
                      value={definition.header}
                      placeholder="Add a short line of text"
                      disabled={busy}
                      onChange={(e) => edit({ header: e.target.value })}
                      onFocus={(e) => visited.current.add(e.target)}
                      onBlur={(e) => tidyUp(e.target)}
                    />
                    {addVariableTo("header")}
                  </div>
                )}
              </Field>
            )}
            <Field
              label="Body"
              required
              length={[...definition.body].length}
              limit={1024}
              errors={errorsOf("body")}
              hint={hint}
            >
              {(control) => (
                <div className="rounded-md border border-input shadow-xs focus-within:border-ring focus-within:ring-1 focus-within:ring-ring has-aria-invalid:border-destructive">
                  <Textarea
                    {...control}
                    ref={body}
                    aria-required
                    className="min-h-28 rounded-b-none border-0 shadow-none focus-visible:outline-none"
                    value={definition.body}
                    placeholder="Hi {{1}}, your order {{2}} is ready."
                    disabled={busy}
                    onChange={(e) => edit({ body: e.target.value })}
                    onFocus={(e) => visited.current.add(e.target)}
                    onBlur={(e) => tidyUp(e.target)}
                  />
                  <div
                    role="toolbar"
                    aria-label="Text style"
                    className="flex flex-wrap items-center gap-1 border-t p-1"
                  >
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Emoji"
                      title="Emoji"
                      disabled={busy}
                      {...keepCaret}
                      onClick={() => setEmoji(true)}
                    >
                      <Smile size={16} />
                    </Button>
                    {styles.map(([label, mark, letter, look]) => (
                      <Button
                        key={label}
                        variant="ghost"
                        size="icon"
                        aria-label={label}
                        title={label}
                        disabled={busy}
                        {...keepCaret}
                        onClick={() => style(mark)}
                      >
                        <span className={look}>{letter}</span>
                      </Button>
                    ))}
                    <span className="ml-auto">{addVariableTo("body")}</span>
                  </div>
                </div>
              )}
            </Field>
            <Field
              label="Footer"
              length={[...definition.footer].length}
              limit={60}
              errors={errorsOf("footer")}
            >
              {(control) => (
                <Input
                  {...control}
                  value={definition.footer}
                  placeholder="Add a short line of text"
                  disabled={busy}
                  onChange={(e) => edit({ footer: e.target.value })}
                />
              )}
            </Field>
          </Section>
          {samples.length > 0 && (
            <Section
              title="Variable samples"
              hint="Meta needs a sample for every variable to review your template. Do not use real customer details."
            >
              {samples.map(({ part, fields }) => (
                <div key={part} className="space-y-3">
                  <h3 className="text-sm font-medium">
                    {part === "header" ? "Header" : "Body"}
                  </h3>
                  {fields.map((field) => {
                    const key = samplePrefix[part] + field;
                    return (
                      <Field
                        key={key}
                        label={`Sample for {{${field}}} in the ${part}`}
                        visibleLabel={
                          <code className="rounded-sm bg-amber-100 px-1.5 py-0.5 break-all">{`{{${field}}}`}</code>
                        }
                        required
                        errors={errorsOf(`sample.${key}`)}
                      >
                        {(control) => (
                          <Input
                            {...control}
                            aria-required
                            value={templateValue(definition.examples, key)}
                            placeholder={`Enter content for {{${field}}}`}
                            maxLength={1024}
                            disabled={busy}
                            onChange={(e) => setExample(key, e.target.value)}
                          />
                        )}
                      </Field>
                    );
                  })}
                </div>
              ))}
            </Section>
          )}
          <Section
            title="Buttons"
            hint="Optional. Let customers reply, visit your website or call you."
          >
            <ButtonRows
              buttons={definition.buttons}
              disabled={busy}
              errorsOf={errorsOf}
              onChange={(buttons) => edit({ buttons })}
            />
            {[
              ...errorsOf("buttons"),
              ...(desktopHidden(definition.buttons)
                ? ["These buttons will not show on WhatsApp desktop."]
                : []),
            ].map((note) => (
              <p key={note} className="text-sm text-amber-800">
                {note}
              </p>
            ))}
          </Section>
        </div>
      </MakerBody>
      <footer className="flex shrink-0 flex-wrap items-center gap-3 border-t bg-card px-4 py-3">
        <div role="status" className="min-w-0 flex-1 basis-60 text-sm">
          {error ? (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          ) : problems.length > 0 ? (
            <button
              type="button"
              className="min-h-9 font-medium text-destructive underline underline-offset-2 max-md:min-h-11"
              onClick={jump}
            >
              {problems.length === 1
                ? "1 thing to fix"
                : `${problems.length} things to fix`}
            </button>
          ) : (
            !connected && (
              <p className="text-amber-800">
                Connect WhatsApp to submit this for review.
              </p>
            )
          )}
        </div>
        <div className="flex flex-wrap gap-2 max-sm:w-full">
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void save(false)}
          >
            {saving === "draft" && <Spinner />}
            {saving === "draft" ? "Saving…" : "Save draft"}
          </Button>
          <Button
            className="max-sm:flex-1"
            disabled={busy || !connected}
            onClick={submit}
          >
            {saving === "review" && <Spinner />}
            {saving === "review"
              ? "Submitting…"
              : simulated
                ? "Submit for simulated review"
                : "Submit for review"}
          </Button>
        </div>
      </footer>
      <Dialog
        open={emoji}
        onOpenChange={setEmoji}
        onOpenChangeComplete={(open) => {
          const element = body.current;
          if (open || !element || !picked.current) return;
          const { start, end } = selected(element);
          typeInto(element, picked.current, start, end);
          picked.current = "";
        }}
      >
        <DialogContent className="sm:max-w-fit" finalFocus={body}>
          <DialogHeader>
            <DialogTitle>Emoji</DialogTitle>
          </DialogHeader>
          <EmojiPicker
            onPick={(chosen) => {
              picked.current = chosen;
              setEmoji(false);
            }}
          />
        </DialogContent>
      </Dialog>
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
    </>
  );
}
