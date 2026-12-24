"use client";

import type { ReactNode } from "react";
import { Copy, ExternalLink, Phone, Reply } from "lucide-react";
import type { TemplateButton } from "@/lib/api";
import { templateText } from "@/lib/whatsapp-templates";

const icons = {
  QUICK_REPLY: Reply,
  URL: ExternalLink,
  PHONE_NUMBER: Phone,
  COPY_CODE: Copy,
};

// WhatsApp's *bold*, _italic_ and ~strikethrough~. Markers only count at word
// edges, so variable names with underscores are left alone.
const marked = /((?<![\w{])(?:\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)(?![\w}]))/g;

function formatted(text: string): ReactNode[] {
  return text.split(marked).map((part, index) => {
    if (index % 2 === 0) return part;
    const inner = part.slice(1, -1);
    if (part[0] === "*") return <strong key={index}>{inner}</strong>;
    if (part[0] === "_") return <em key={index}>{inner}</em>;
    return <s key={index}>{inner}</s>;
  });
}

export function WhatsAppTemplatePreview({
  header = "",
  headerValue = "",
  body,
  footer,
  buttons = [],
  values,
}: {
  header?: string;
  headerValue?: string;
  body: string;
  footer: string;
  buttons?: TemplateButton[];
  values: Record<string, string>;
}) {
  return (
    <div
      aria-label="Message preview"
      className="space-y-1 rounded-lg bg-[#edf4ef] p-3 text-sm text-slate-900"
    >
      <div className="rounded-lg rounded-tl-sm bg-white p-3 shadow-xs">
        {header && (
          <p className="mb-1 break-words font-semibold">
            {header.replace(/\{\{[^}]*\}\}/g, (token) => headerValue || token)}
          </p>
        )}
        <p className="whitespace-pre-wrap break-words">
          {body
            ? formatted(templateText(body, values))
            : "Your message preview"}
        </p>
        {footer && (
          <p className="mt-2 whitespace-pre-wrap break-words text-xs text-muted-foreground">
            {footer}
          </p>
        )}
      </div>
      {buttons.map((button, index) => {
        // Templates from WhatsApp Manager can carry kinds Relay does not know.
        const Icon = icons[button.type] ?? Reply;
        return (
          <p
            key={index}
            className="flex items-center justify-center gap-2 rounded-lg bg-white p-2 text-center font-medium break-all text-[#0a6cd6] shadow-xs"
          >
            <Icon size={14} className="shrink-0" />
            {button.type === "COPY_CODE"
              ? "Copy offer code"
              : button.text || "Button"}
          </p>
        );
      })}
    </div>
  );
}
