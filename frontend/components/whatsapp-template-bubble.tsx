"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import { WhatsAppTemplatePreview } from "@/components/whatsapp-template-preview";
import { cn } from "@/lib/utils";

type Preview = ComponentProps<typeof WhatsAppTemplatePreview>;

// The chat wallpaper a template card shows its message on.
const wallpaper = "bg-[#efeae2]";

/** The message on a card: shown whole unless it is very long. */
export function TemplateCardChat(props: Preview) {
  const box = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState(false);

  useEffect(() => {
    const element = box.current;
    const message = element?.firstElementChild;
    if (!element || !message) return;
    const observer = new ResizeObserver(() =>
      setCut(element.scrollHeight > element.clientHeight),
    );
    observer.observe(element);
    observer.observe(message);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={box}
      className={cn(
        "relative max-h-[30rem] flex-1 overflow-hidden [&_img]:max-h-32 [&_video]:max-h-32",
        wallpaper,
      )}
    >
      {/* inert: the card handles clicks, so a video header must not take focus. */}
      <div inert>
        <WhatsAppTemplatePreview {...props} highlighted />
      </div>
      {cut && (
        <p className="absolute inset-x-0 bottom-0 bg-linear-to-t from-[#efeae2] from-40% to-transparent pt-8 pb-2 text-center text-xs text-slate-600">
          See full message
        </p>
      )}
    </div>
  );
}

/** The whole message on the chat wallpaper, without a drawn phone. */
export function TemplateMessage(props: Preview) {
  return (
    <div className={cn("rounded-xl", wallpaper)}>
      <WhatsAppTemplatePreview {...props} highlighted />
    </div>
  );
}

/** The whole message on a phone screen. */
export function TemplatePhone({
  fill,
  ...props
}: Preview & {
  /** Take the height of the container and scroll a long message inside. */
  fill?: boolean;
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
        {...(fill && { tabIndex: 0, role: "group", "aria-label": "Message" })}
      >
        <WhatsAppTemplatePreview {...props} highlighted />
      </div>
    </div>
  );
}
