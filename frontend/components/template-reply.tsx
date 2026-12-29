"use client";

import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { FileText, MapPin, Paperclip, Send, X } from "lucide-react";
import { useTouchKeyboard } from "@/components/use-screen";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/skeleton";
import { formatted, highlight } from "@/components/whatsapp-text";
import type { Template } from "@/lib/api";
import { fillState, oneLine, type Fill } from "@/lib/template-fills";
import {
  headerFileProblem,
  headerFiles,
  isFile,
} from "@/lib/whatsapp-template-files";
import { plainName } from "@/lib/whatsapp-template-rows";
import {
  languageLabel,
  placeFields,
  templateExtraFields,
  templateFieldLabel,
  templateValue,
  variables,
} from "@/lib/whatsapp-templates";

/** A template in place of the reply box, with gaps to type into. */
export function TemplateReply({
  base,
  template,
  fill,
  focusFirst,
  hint,
  error,
  sending,
  onChange,
  onUpload,
  onClose,
  onSend,
}: {
  base: string;
  template: Template;
  fill: Fill;
  /** False when the person returns to a chat, as focus opens a keyboard. */
  focusFirst: boolean;
  /** Why nothing can be sent now, whatever is typed. */
  hint: string;
  error: string;
  sending: boolean;
  onChange: (part: Partial<Pick<Fill, "values" | "extra" | "media">>) => void;
  onUpload: (file: File) => Promise<void>;
  onClose: () => void;
  onSend: () => void;
}) {
  const touch = useTouchKeyboard();
  const form = useRef<HTMLFormElement>(null);
  const [uploading, setUploading] = useState(false);
  const [fileError, setFileError] = useState("");
  const { ready, problem } = fillState(template, fill);
  const canSend = ready && !hint && !sending && !uploading;
  const title = plainName(template.name);
  const format = isFile(template.header_format)
    ? template.header_format
    : undefined;
  // A number says nothing about itself, so its sample does.
  const hintFor = (key: string) => {
    const hint = templateValue(template.hints ?? {}, key);
    return hint && `e.g. ${hint}`;
  };

  /** The next empty gap after `from`, then any earlier one. */
  const nextGap = (from?: Element) => {
    const gaps = [
      ...form.current!.querySelectorAll<HTMLInputElement>("[data-gap]"),
    ];
    const start = from ? gaps.indexOf(from as HTMLInputElement) + 1 : 0;
    return [...gaps.slice(start), ...gaps.slice(0, start)].find((gap) =>
      gap.type === "file" ? !gap.dataset.filled : !gap.value.trim(),
    );
  };
  const send = () =>
    form.current!.querySelector<HTMLButtonElement>('[type="submit"]');
  const wantsFocus = useRef(focusFirst);
  useEffect(() => {
    if (!wantsFocus.current) return;
    // After the list has closed and given up the focus.
    const frame = requestAnimationFrame(() => {
      wantsFocus.current = false;
      (nextGap() ?? send())?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const gap = (
    label: string,
    value: string,
    change: (value: string) => void,
    max = 1024,
    placeholder = label,
  ) => (
    <input
      data-gap=""
      className="template-gap"
      aria-label={label}
      placeholder={placeholder}
      value={value}
      maxLength={max}
      readOnly={sending}
      autoComplete="off"
      enterKeyHint="next"
      style={
        {
          "--chars": Math.max(placeholder.length, value.length) + 2,
        } as CSSProperties
      }
      onChange={(event) => change(oneLine(event.target.value))}
    />
  );
  const extras = new Map(
    templateExtraFields(template).map((field) => [
      field.key,
      gap(
        field.label,
        templateValue(fill.extra, field.key),
        (value) => onChange({ extra: { [field.key]: value } }),
        field.max,
        (field.key === "header" &&
          hintFor(`header:${template.header_parameter}`)) ||
          field.label,
      ),
    ]),
  );
  // Gaps are numbered, because a name's underscores would read as italics.
  const body = template.body.replace(variables, (_, field: string) =>
    highlight(String(template.parameters.indexOf(field))),
  );
  const [beforeGap, afterGap = ""] = template.header.split(/\{\{[^}]*\}\}/) as [
    string,
    string?,
  ];

  async function upload(file: File) {
    const wrong = headerFileProblem(format!, file);
    setFileError(wrong);
    if (wrong) return;
    setUploading(true);
    try {
      await onUpload(file);
    } catch (cause) {
      setFileError((cause as Error).message || "Could not upload.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <form
      ref={form}
      className="template-reply"
      aria-label={`Template: ${title}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) onSend();
      }}
      onKeyDown={(event) => {
        // Escape and Enter also end the choice of a word on some keyboards.
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Escape") {
          event.preventDefault();
          if (!sending) onClose();
        }
        const target = event.target as HTMLElement;
        if (event.key !== "Enter" || !target.matches(".template-gap")) return;
        // Enter never sends by itself: the message can only be read once full.
        event.preventDefault();
        (nextGap(target) ?? send())?.focus();
      }}
    >
      <div className="template-reply-head">
        <h3>{title}</h3>
        <span className="text-xs text-muted-foreground">
          {languageLabel(template.language).split(" · ")[0]}
        </span>
        {template.simulated && (
          <Badge variant="secondary">Simulated delivery</Badge>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Close template"
          disabled={sending}
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <div className="template-reply-body" role="group" aria-label="Message">
        {format && (
          <div className="template-file">
            {fill.media && format === "IMAGE" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/api/v1${base}/media/${fill.media}`} alt="Header" />
            ) : (
              fill.media && <FileText size={20} aria-hidden="true" />
            )}
            <label>
              <input
                data-gap=""
                data-filled={fill.media && ""}
                type="file"
                className="sr-only"
                aria-label="Header file"
                accept={headerFiles[format].accept}
                disabled={sending || uploading}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void upload(file);
                }}
              />
              <Paperclip size={16} aria-hidden="true" />
              {fill.media
                ? "Change file"
                : `Add ${headerFiles[format].label.toLowerCase()}`}
            </label>
            {template.sample_media_id &&
              fill.media !== template.sample_media_id && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={sending || uploading}
                  onClick={() => {
                    setFileError("");
                    onChange({ media: template.sample_media_id });
                  }}
                >
                  Use the sample file
                </Button>
              )}
            <span role="status">
              {uploading
                ? "Uploading…"
                : !fill.media
                  ? headerFiles[format].hint
                  : fill.media === template.sample_media_id
                    ? "Using the sample file."
                    : "File attached."}
            </span>
          </div>
        )}
        {template.header_format === "LOCATION" && (
          <div className="template-place">
            <MapPin size={18} aria-hidden="true" />
            {placeFields.map(({ key }) => (
              <Fragment key={key}>{extras.get(key)}</Fragment>
            ))}
            <span>
              For the map position, right-click the place in Google Maps, or
              touch and hold it on a phone. Then copy the two numbers.
            </span>
          </div>
        )}
        {template.header && (
          <p className="font-semibold">
            {beforeGap}
            {extras.get("header")}
            {afterGap}
          </p>
        )}
        <p>
          {formatted(body, (index) => {
            const field = template.parameters[Number(index)];
            return gap(
              templateFieldLabel(field),
              templateValue(fill.values, field),
              (value) => onChange({ values: { [field]: value } }),
              1024,
              hintFor(field) || undefined,
            );
          })}
        </p>
        {template.footer && (
          <p className="text-xs text-muted-foreground">{template.footer}</p>
        )}
        {template.buttons.map((button, index) => (
          <p key={index} className="template-reply-button">
            {button.type === "COPY_CODE" ? "Copy offer code" : button.text}{" "}
            {extras.get(`button.${index}`)}
          </p>
        ))}
      </div>
      {(error || fileError || problem) && (
        <p role="alert" className="text-sm text-red-700">
          {error || fileError || problem}
        </p>
      )}
      <div className="template-reply-foot">
        <p>
          {hint ||
            (touch
              ? ""
              : ready
                ? "Ready to send."
                : "Tab or Enter moves to the next gap")}
        </p>
        <Button type="submit" size="sm" disabled={!canSend}>
          {sending ? <Spinner /> : <Send size={13} />}
          {sending ? "Sending…" : "Send template"}
        </Button>
      </div>
    </form>
  );
}
