"use client";

import type { ComponentProps, ReactNode } from "react";
import { WhatsAppTemplatePreview } from "@/components/whatsapp-template-preview";
import { cn } from "@/lib/utils";

type Preview = ComponentProps<typeof WhatsAppTemplatePreview>;

// The chat wallpaper behind a message.
const wallpaper = "bg-[#efeae2]";

/** The whole message on the chat wallpaper, without a drawn phone. */
export function TemplateMessage(props: Preview) {
  return (
    <div className={cn("rounded-xl", wallpaper)}>
      <WhatsAppTemplatePreview {...props} highlighted />
    </div>
  );
}

/** A drawn phone with an open chat. */
export function PhoneFrame({
  fill,
  children,
  ...props
}: ComponentProps<"div"> & {
  /** Take the height of the container and scroll a long message inside. */
  fill?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "mx-auto w-full max-w-xs overflow-hidden rounded-[2rem] border-8 border-neutral-900",
        fill && "flex min-h-0 max-w-none flex-1 flex-col",
      )}
    >
      <div className="flex shrink-0 items-center gap-2 bg-[#008069] px-4 py-3 text-white">
        <span className="size-8 rounded-full bg-white/25" />
        <span className="font-semibold">Your business</span>
      </div>
      <div
        className={cn(
          fill ? "min-h-0 flex-1 overflow-auto" : "min-h-72",
          wallpaper,
        )}
        {...props}
      >
        {children}
      </div>
    </div>
  );
}

/** The whole message on a phone screen. */
export function TemplatePhone({
  fill,
  ...props
}: Preview & { fill?: boolean }) {
  return (
    <PhoneFrame
      fill={fill}
      {...(fill && { tabIndex: 0, role: "group", "aria-label": "Message" })}
    >
      <WhatsAppTemplatePreview {...props} highlighted />
    </PhoneFrame>
  );
}
