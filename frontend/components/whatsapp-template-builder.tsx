"use client";

import dynamic from "next/dynamic";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { Eye, Smile, X } from "lucide-react";
import {
  MessageEditor,
  type MessageEditorHandle,
} from "@/components/message-editor";
import {
  PhoneFrame,
  TemplateMessage,
  TemplatePhone,
} from "@/components/whatsapp-template-bubble";
import { ButtonSettings } from "@/components/whatsapp-template-button-settings";
import {
  MakerBar,
  MakerBody,
} from "@/components/whatsapp-template-maker-parts";
import {
  buttonIcons,
  HeaderFile,
} from "@/components/whatsapp-template-preview";
import { useScreen } from "@/components/use-screen";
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
import {
  api,
  uploadMedia,
  type Definition,
  type HeaderFormat,
  type Purpose,
} from "@/lib/api";
import {
  fieldFor,
  fieldFromLabel,
  keepPlain,
  kindOf,
  kinds,
  makeChanging,
  namedDefinition,
  renameField,
  type Kind,
} from "@/lib/template-editing";
import { plainName, purposes } from "@/lib/whatsapp-template-rows";
import { headerFileProblem, headerFiles } from "@/lib/whatsapp-template-files";
import {
  desktopHidden,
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

/** The parts of a message that can hold changing words. */
const parts = {
  header: { prefix: "header:", most: 1 },
  body: { prefix: "", most: 20 },
} as const;
type PartName = keyof typeof parts;

const mediaPills: Record<HeaderFormat, string> = {
  IMAGE: "Picture",
  VIDEO: "Video",
  DOCUMENT: "PDF document",
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3">
      <h3 className="text-sm font-semibold text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

/** What a changing part is called in the inbox. Saved when the field is left. */
function PartLabel({
  field,
  disabled,
  onRename,
}: {
  field: string;
  disabled: boolean;
  onRename: (label: string) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const save = () => {
    if (typed !== null) onRename(typed);
    setTyped(null);
  };
  return (
    <Input
      aria-label={`What your team calls ${templateFieldLabel(field)}`}
      value={typed ?? templateFieldLabel(field)}
      maxLength={40}
      disabled={disabled}
      onChange={(e) => setTyped(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === "Enter" && save()}
    />
  );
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
  const [draft, setDraft] = useState(() => ({
    ...initial,
    definition: namedDefinition(initial.definition),
  }));
  const { definition } = draft;
  const [saved, setSaved] = useState(() => JSON.stringify(definition));
  const [name, setName] = useState(() =>
    definition.name ? plainName(definition.name) : "",
  );
  const [otherLanguage, setOtherLanguage] = useState(
    !Object.hasOwn(languages, definition.language),
  );
  const [titleOpen, setTitleOpen] = useState(!!definition.header);
  const [footerOpen, setFooterOpen] = useState(!!definition.footer);
  const [settings, setSettings] = useState<number | null>(null);
  const [viewing, setViewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hint, setHint] = useState("");
  const [emoji, setEmoji] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const phone = useScreen() === "phone";
  const editors = {
    header: useRef<MessageEditorHandle>(null),
    body: useRef<MessageEditorHandle>(null),
  };
  // The part whose words were selected last.
  const active = useRef<PartName>("body");
  const partsList = useRef<HTMLUListElement>(null);
  const format = definition.header_format;
  const problems = templateChecks(definition);
  const blocking = problems.filter(({ level }) => level === "error");
  const promotional = problems.some(({ level }) => level === "warning");
  const dirty = JSON.stringify(definition) !== saved;
  const example = (part: PartName, field: string) =>
    templateValue(definition.examples, parts[part].prefix + field);
  const changing = (["header", "body"] as const).flatMap((part) =>
    templateFields(definition[part]).map((field) => ({ part, field })),
  );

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

  function makeSelectedChange() {
    const part = active.current;
    const editor = editors[part].current;
    if (!editor) return setHint("Select words in the message first.");
    const { start, end } = editor.selection();
    const made = makeChanging(definition[part], start, end, parts[part].most);
    if ("problem" in made) return setHint(made.problem);
    editor.apply(made.text, made.end);
    setExample(parts[part].prefix + made.field, made.example);
  }

  /** Puts text around the selected words of the message. */
  function insert(before: string, after = "") {
    const editor = editors.body.current!;
    const { start, end } = editor.selection();
    const { body } = definition;
    editor.apply(
      body.slice(0, start) +
        before +
        body.slice(start, end) +
        after +
        body.slice(end),
      start + before.length,
      end + before.length,
    );
  }

  function rename(part: PartName, field: string, to: string) {
    if (!to || to === field) return;
    const { prefix } = parts[part];
    // The old example stays, so Undo can bring the old part back.
    edit({
      [part]: renameField(definition[part], field, to),
      examples: {
        ...definition.examples,
        [prefix + to]: example(part, field),
      },
    });
  }

  const others = (part: PartName, field: string) =>
    templateFields(definition[part]).filter((item) => item !== field);

  function showPart(part: PartName, field: string) {
    const index = changing.findIndex(
      (item) => item.part === part && item.field === field,
    );
    partsList.current
      ?.querySelectorAll("li")
      [index]?.querySelector("input")
      ?.focus();
  }

  function chooseHeader(next: HeaderFormat | "TITLE" | null) {
    setTitleOpen(next === "TITLE");
    edit({
      header: "",
      header_media_id: undefined,
      header_format: next === "TITLE" || !next ? undefined : next,
    });
  }

  async function upload(file: File) {
    const problem = headerFileProblem(format!, file);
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
    setError("");
    try {
      const examples = Object.fromEntries(
        changing.map(({ part, field }) => [
          parts[part].prefix + field,
          example(part, field),
        ]),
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

  const mediaUrl =
    definition.header_media_id &&
    `/api/v1${base}/media/${definition.header_media_id}`;
  const headerField = templateFields(definition.header)[0];
  const preview = {
    headerFormat: format,
    mediaUrl,
    header: definition.header,
    headerValue: headerField && example("header", headerField),
    body: definition.body,
    footer: definition.footer,
    buttons: orderButtons(definition.buttons),
    values: definition.examples,
  };

  const editor = (part: PartName, label: string, placeholder: string) => (
    <MessageEditor
      ref={editors[part]}
      value={definition[part]}
      examples={(field) => example(part, field)}
      label={label}
      placeholder={placeholder}
      multiline={part === "body"}
      disabled={busy}
      className={part === "header" ? "mb-2 font-semibold" : "min-h-10"}
      onChange={(text) => edit({ [part]: text })}
      onSelect={() => {
        active.current = part;
      }}
      onPart={(field) => showPart(part, field)}
    />
  );

  const message = (
    <div
      role="group"
      aria-label="Message to edit"
      className="space-y-1 p-3 text-sm text-slate-900 max-md:text-base"
    >
      <div className="rounded-lg rounded-tl-sm bg-white p-3 shadow-xs">
        {format && (
          <div className="mb-2 space-y-1">
            {mediaUrl && <HeaderFile format={format} url={mediaUrl} />}
            <label className="block cursor-pointer rounded-md border border-dashed border-slate-400 p-3 text-center focus-within:outline-2 focus-within:outline-sky-600 hover:bg-slate-50">
              {mediaUrl ? "Change the sample file" : "Choose a sample file"}
              <input
                key={format}
                type="file"
                className="sr-only"
                aria-label="Sample file"
                accept={headerFiles[format].accept}
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void upload(file);
                }}
              />
              <span className="block text-xs text-slate-600">
                {headerFiles[format].hint}
              </span>
            </label>
          </div>
        )}
        {titleOpen && editor("header", "Title", "Your title")}
        {editor("body", "Message", "Write your message here")}
        {footerOpen && (
          <textarea
            aria-label="Small print"
            placeholder="Your small print"
            value={definition.footer}
            maxLength={60}
            rows={Math.ceil(definition.footer.length / 36) || 1}
            disabled={busy}
            className="mt-2 block w-full resize-none rounded-sm bg-transparent text-xs text-slate-600 outline-2 outline-offset-4 outline-transparent placeholder:text-slate-500 hover:outline-sky-200 focus:outline-sky-600 max-md:text-base"
            onChange={(e) =>
              edit({ footer: e.target.value.replace(/[\r\n\t]+/g, " ") })
            }
            onKeyDown={(e: KeyboardEvent) =>
              e.key === "Enter" && e.preventDefault()
            }
          />
        )}
      </div>
      {definition.buttons
        .map((button, index) => ({ button, index }))
        // Replies come first, as in the message Meta gets.
        .sort(
          (a, b) =>
            Number(a.button.type !== "QUICK_REPLY") -
            Number(b.button.type !== "QUICK_REPLY"),
        )
        .map(({ button, index }) => {
          const Icon = buttonIcons[button.type];
          const text =
            button.type === "COPY_CODE" ? "Copy offer code" : button.text;
          return (
            <button
              key={index}
              type="button"
              aria-label={`Button: ${text || "no text yet"}`}
              disabled={busy}
              className="flex min-h-9 w-full items-center justify-center gap-2 rounded-lg bg-white p-2 font-medium break-all text-[#0a6cd6] shadow-xs hover:bg-slate-50"
              onClick={() => setSettings(index)}
            >
              <Icon size={14} className="shrink-0" />
              {text || "Button"}
            </button>
          );
        })}
    </div>
  );

  const pill = (
    label: string,
    on: boolean,
    change: () => void,
    off = false,
  ) => (
    <Button
      key={label}
      variant={on ? "default" : "outline"}
      aria-pressed={on}
      disabled={busy || off}
      onClick={change}
    >
      {label}
    </Button>
  );

  // Keeps the words in the message selected while a control is pressed.
  const keepSelection = {
    onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
  };

  return (
    <>
      <MakerBar title="Your template" disabled={busy} onBack={leave}>
        <Button
          variant={viewing ? "default" : "outline"}
          aria-pressed={viewing}
          onClick={() => setViewing(!viewing)}
        >
          <Eye size={16} /> Preview
        </Button>
      </MakerBar>
      <MakerBody
        message={
          <>
            {viewing ? (
              phone ? (
                <TemplateMessage {...preview} />
              ) : (
                <TemplatePhone fill {...preview} />
              )
            ) : phone ? (
              <div className="rounded-xl bg-[#efeae2]">{message}</div>
            ) : (
              <PhoneFrame fill>{message}</PhoneFrame>
            )}
            {!viewing && (
              <div
                role="toolbar"
                aria-label="Wording"
                className="flex shrink-0 flex-wrap items-center gap-2"
                {...keepSelection}
              >
                <Button
                  className="w-full"
                  variant="outline"
                  disabled={busy}
                  onClick={makeSelectedChange}
                >
                  Make selected words change
                </Button>
                {(
                  [
                    ["Bold", "*", "B", "font-bold"],
                    ["Italic", "_", "I", "italic"],
                    ["Strikethrough", "~", "S", "line-through"],
                  ] as const
                ).map(([label, mark, letter, style]) => (
                  <Button
                    key={label}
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
                  variant="outline"
                  size="icon"
                  aria-label="Emoji"
                  disabled={busy}
                  onClick={() => setEmoji(true)}
                >
                  <Smile size={16} />
                </Button>
                <span className="ml-auto text-xs text-muted-foreground">
                  {[...definition.body].length}/1024
                </span>
              </div>
            )}
            <p role="status" className="shrink-0 text-sm text-amber-800">
              {hint}
            </p>
          </>
        }
      >
        <div className="space-y-1">
          <h2 className="text-2xl font-semibold tracking-tight">
            Make it yours
          </h2>
          <p className="text-muted-foreground">
            Click any part of the message and type.
          </p>
        </div>
        {reason && (
          <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm break-words text-red-800">
            Meta rejected the original: {reason} Change the wording, then send
            this copy.
          </p>
        )}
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
        <Section title="Words that change for each customer">
          {changing.length ? (
            <ul ref={partsList} className="space-y-3">
              {changing.map(({ part, field }, index) => {
                const label = templateFieldLabel(field);
                const where = part === "header" ? "title" : "message";
                return (
                  <li
                    // The name changes while the row is in use.
                    key={index}
                    aria-label={`${label} in the ${where}`}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg border bg-card p-3 sm:max-md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
                  >
                    <Input
                      aria-label={`Example of ${label}`}
                      placeholder={`Example of ${label.toLowerCase()}`}
                      value={example(part, field)}
                      maxLength={1024}
                      disabled={busy}
                      onChange={(e) =>
                        setExample(parts[part].prefix + field, e.target.value)
                      }
                    />
                    <div className="max-sm:col-span-2 max-sm:row-start-2 md:max-lg:col-span-2 md:max-lg:row-start-2">
                      <Select
                        className="w-full"
                        aria-label={`What ${label} is`}
                        value={kindOf(field)}
                        disabled={busy}
                        onValueChange={(kind) =>
                          kind !== kindOf(field) &&
                          rename(
                            part,
                            field,
                            fieldFor(kind as Kind, others(part, field)),
                          )
                        }
                      >
                        {Object.entries(kinds).map(([kind, text]) => (
                          <SelectItem key={kind} value={kind}>
                            {text}
                          </SelectItem>
                        ))}
                      </Select>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Stop changing ${label}`}
                      title="Keep these words the same for everyone"
                      disabled={busy}
                      onClick={() =>
                        edit({
                          [part]: keepPlain(
                            definition[part],
                            field,
                            example(part, field),
                          ),
                        })
                      }
                    >
                      <X size={16} />
                    </Button>
                    {kindOf(field) === "other" && (
                      <label className="col-span-full space-y-1 text-sm">
                        <span className="text-muted-foreground">
                          What your team sees when filling it in
                        </span>
                        <PartLabel
                          field={field}
                          disabled={busy}
                          onRename={(typed) => {
                            if (typed === label) return;
                            const to = fieldFromLabel(
                              typed,
                              others(part, field),
                            );
                            if (to) rename(part, field, to);
                            else setHint("Name it in English letters.");
                          }}
                        />
                      </label>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm">None yet.</p>
          )}
          <p className="text-sm text-muted-foreground">
            To add one, select words in the message and press “Make selected
            words change”. The words become the example Meta asks for, so never
            use a real customer’s details.
          </p>
        </Section>
        <Section title="Add or remove">
          <div className="flex flex-wrap gap-2">
            {pill("Title", titleOpen, () =>
              chooseHeader(titleOpen ? null : "TITLE"),
            )}
            {(Object.keys(mediaPills) as HeaderFormat[]).map((item) =>
              pill(
                mediaPills[item],
                format === item,
                () => chooseHeader(format === item ? null : item),
                !mediaHeaders && format !== item,
              ),
            )}
            {pill("Small print", footerOpen, () => {
              setFooterOpen(!footerOpen);
              edit({ footer: "" });
            })}
            <Button
              variant="outline"
              disabled={busy || definition.buttons.length >= 10}
              onClick={() => {
                edit({
                  buttons: [
                    ...definition.buttons,
                    { type: "QUICK_REPLY", text: "" },
                  ],
                });
                setSettings(definition.buttons.length);
              }}
            >
              Add button
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            A message has a title or one file, not both. Press a button in the
            message to change it.
            {!mediaHeaders && " Files need the Meta app ID to be configured."}
            {desktopHidden(definition.buttons) &&
              " These buttons will not show on WhatsApp desktop."}
          </p>
        </Section>
        <Section title="Name and language">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span>Template name</span>
              <Input
                value={name}
                maxLength={100}
                placeholder="Order shipped"
                disabled={busy}
                onChange={(e) => {
                  setName(e.target.value);
                  edit({ name: templateName(e.target.value) });
                }}
              />
              <span className="block text-xs text-muted-foreground">
                {definition.name
                  ? `Meta gets it as ${definition.name}`
                  : "Your team finds the message by this name."}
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
            <div className="space-y-1 text-sm">
              <label htmlFor="template-purpose">Group</label>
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
            </div>
            <div className="space-y-1 text-sm">
              <label htmlFor="template-category">Category</label>
              <Select
                id="template-category"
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
              <span className="block text-xs text-muted-foreground">
                {definition.category === "UTILITY"
                  ? "For a customer’s request or transaction."
                  : "For offers and news."}
              </span>
            </div>
          </div>
        </Section>
      </MakerBody>
      <footer className="flex shrink-0 flex-wrap items-center gap-3 border-t bg-card px-4 py-3">
        <div className="min-w-0 flex-1 basis-60 text-sm">
          {error ? (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          ) : (
            <p
              role="status"
              className={blocking.length ? "text-amber-800" : "text-green-700"}
            >
              {blocking.length
                ? `${blocking[0].message}${blocking.length > 1 ? ` (${blocking.length - 1} more to fix)` : ""}`
                : connected
                  ? "No problems found."
                  : "Connect WhatsApp to send this for review."}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2 max-sm:w-full">
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void save(false)}
          >
            Save draft
          </Button>
          <Button
            className="max-sm:flex-1"
            disabled={busy || !connected || blocking.length > 0}
            onClick={() => void save(true)}
          >
            {simulated
              ? "Send for simulated review"
              : "Send to Meta for review"}
          </Button>
        </div>
      </footer>
      {settings !== null && definition.buttons[settings] && (
        <ButtonSettings
          buttons={definition.buttons}
          index={settings}
          category={definition.category}
          onChange={(buttons) => edit({ buttons })}
          onClose={() => setSettings(null)}
        />
      )}
      <Dialog open={emoji} onOpenChange={setEmoji}>
        <DialogContent className="sm:max-w-fit">
          <DialogHeader>
            <DialogTitle>Emoji</DialogTitle>
          </DialogHeader>
          <EmojiPicker
            onPick={(picked) => {
              setEmoji(false);
              insert(picked);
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
