"use client";

import { Copy, ExternalLink, MapPin, Phone, Reply } from "lucide-react";
import type { HeaderFormat, Place, TemplateButton } from "@/lib/api";
import { cn } from "@/lib/utils";
import { headerFiles } from "@/lib/whatsapp-template-files";
import {
  templateText,
  templateValue,
  variables,
} from "@/lib/whatsapp-templates";
import { formatted, highlight } from "@/components/whatsapp-text";

export const buttonIcons = {
  QUICK_REPLY: Reply,
  URL: ExternalLink,
  PHONE_NUMBER: Phone,
  COPY_CODE: Copy,
};

/** A drawn map. It stands for any place, so nothing loads from outside. */
export function PlaceCard({ place }: { place: Place }) {
  return (
    <div className="mb-2">
      <MapPicture />
      <p className="mt-1 font-semibold break-words">
        {templateValue(place, "location.name") || "Place name"}
      </p>
      <p className="text-xs break-words text-muted-foreground">
        {templateValue(place, "location.address") || "Address"}
      </p>
    </div>
  );
}

/** A drawing, so no map service learns about the place. */
export function MapPicture() {
  return (
    <div className="relative grid h-28 place-items-center overflow-hidden rounded-md bg-[#e4ebe0]">
      <span className="absolute inset-x-0 top-1/2 h-2 -rotate-6 bg-white" />
      <span className="absolute inset-y-0 left-1/4 w-2 rotate-12 bg-white" />
      <span className="absolute inset-y-0 right-1/4 w-2 -rotate-6 bg-white" />
      <MapPin
        size={32}
        aria-hidden="true"
        className="relative fill-red-600 text-white"
      />
    </div>
  );
}

/** The picture, video, document or map above the message. */
function HeaderMedia({
  format,
  url,
  place = {},
}: {
  format?: HeaderFormat;
  url?: string;
  place?: Place;
}) {
  if (!format) return null;
  if (format === "LOCATION") return <PlaceCard place={place} />;
  if (format === "IMAGE" && url)
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt="Header image"
        className="mb-2 max-h-48 w-full rounded-md object-cover"
      />
    );
  if (format === "VIDEO" && url)
    return (
      <video
        src={url}
        aria-label="Header video"
        controls
        preload="metadata"
        className="mb-2 max-h-48 w-full rounded-md"
      />
    );
  return (
    <p className="mb-2 rounded-md bg-slate-100 p-4 text-center text-muted-foreground">
      {headerFiles[format].label}
      {url ? " attached" : " header"}
    </p>
  );
}

export function WhatsAppTemplatePreview({
  headerFormat,
  mediaUrl,
  place,
  header = "",
  headerValue = "",
  body,
  footer,
  buttons = [],
  values,
  highlighted,
}: {
  headerFormat?: HeaderFormat;
  mediaUrl?: string;
  /** What a location header shows. */
  place?: Place;
  header?: string;
  headerValue?: string;
  body: string;
  footer: string;
  buttons?: TemplateButton[];
  values: Record<string, string>;
  /** Mark the parts that change for each customer. */
  highlighted?: boolean;
}) {
  const shown = highlighted
    ? body.replace(variables, (token, field: string) =>
        highlight(templateValue(values, field) || token),
      )
    : templateText(body, values);
  return (
    <div
      aria-label="Message preview"
      className={cn(
        "space-y-1 rounded-lg p-3 text-sm text-slate-900",
        !highlighted && "bg-[#edf4ef]",
      )}
    >
      <div className="rounded-lg rounded-tl-sm bg-white p-3 shadow-xs">
        <HeaderMedia format={headerFormat} url={mediaUrl} place={place} />
        {header && (
          <p className="mb-1 break-words font-semibold">
            {header.replace(/\{\{[^}]*\}\}/g, (token) => headerValue || token)}
          </p>
        )}
        <p className="whitespace-pre-wrap break-words">
          {body ? formatted(shown) : "Your message preview"}
        </p>
        {footer && (
          <p className="mt-2 whitespace-pre-wrap break-words text-xs text-muted-foreground">
            {footer}
          </p>
        )}
      </div>
      {buttons.map((button, index) => {
        // Templates from WhatsApp Manager can carry kinds Relay does not know.
        const Icon = buttonIcons[button.type] ?? Reply;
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
