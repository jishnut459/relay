import { useState } from "react";
import { Download } from "lucide-react";
import { ChatImage } from "@/components/chat-image";
import { playAlone, VoicePlayer } from "@/components/voice-player";
import { MapPicture } from "@/components/whatsapp-template-preview";
import { formatted } from "@/components/whatsapp-text";
import type { Message, MessageDetails, QuotedMessage } from "@/lib/api";
import { fileKind, fileSize, previewText } from "@/lib/media-text";

const colors: Record<string, string> = {
  PDF: "bg-red-700",
  DOC: "bg-blue-700",
  DOCX: "bg-blue-700",
  XLS: "bg-green-700",
  XLSX: "bg-green-700",
  CSV: "bg-green-700",
};

function DocumentCard({
  name,
  type,
  size,
  src,
}: {
  name?: string;
  type?: string | null;
  size?: number | null;
  /** Without it, the file was not saved and cannot be opened. */
  src?: string;
}) {
  const kind = fileKind(name, type ?? "");
  const card = (
    <>
      <span
        aria-hidden="true"
        className={`grid h-10 min-w-9 shrink-0 place-items-center rounded px-1 text-[10px] font-bold text-white ${colors[kind] ?? "bg-slate-600"}`}
      >
        {kind}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold break-words">
          {name || "Document"}
        </span>
        <span className="block text-xs text-muted-foreground">
          {kind === "FILE" ? "File" : kind}
          {size ? ` · ${fileSize(size)}` : ""}
        </span>
      </span>
    </>
  );
  const look =
    "my-1 flex w-72 max-w-full items-center gap-2.5 rounded-md bg-black/5 p-2.5";
  if (!src) return <div className={look}>{card}</div>;
  return (
    <a href={src} download className={`${look} hover:bg-black/10`}>
      {card}
      <Download size={18} aria-hidden="true" className="shrink-0" />
    </a>
  );
}

/** A file in the chat, shown or played in place where the browser can. */
export function MessageFile({
  message,
  src,
}: {
  message: Message;
  src: string;
}) {
  const [broken, setBroken] = useState(false);
  const { media_type: type, media_size: size, details } = message;
  const card = (
    <DocumentCard name={details?.file_name} type={type} size={size} src={src} />
  );
  if (broken)
    return (
      <>
        {card}
        <p className="text-xs text-muted-foreground">
          This browser cannot play it. Download it to open it.
        </p>
      </>
    );
  if (type === "image/webp")
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt="Sticker" className="my-1 size-36 object-contain" />
    );
  if (type?.startsWith("image/")) return <ChatImage src={src} />;
  if (type?.startsWith("audio/"))
    return (
      <VoicePlayer
        src={src}
        label={details?.voice ? "voice message" : "audio"}
        onError={() => setBroken(true)}
      />
    );
  if (type?.startsWith("video/"))
    return (
      <video
        // The time makes phones show the first picture before it plays.
        src={`${src}#t=0.001`}
        aria-label="Video"
        controls
        playsInline
        preload="metadata"
        onPlay={(e) => playAlone(e.currentTarget)}
        onError={() => setBroken(true)}
        className="my-1 max-h-80 w-72 max-w-full rounded-md bg-black"
      />
    );
  return card;
}

/** The name of a file that Relay could not save. */
export const UnsavedFile = ({ name }: { name: string }) => (
  <DocumentCard name={name} />
);

function SharedPlace({
  place,
}: {
  place: NonNullable<MessageDetails["location"]>;
}) {
  const position = `${place.latitude},${place.longitude}`;
  return (
    <div className="w-72 max-w-full">
      <MapPicture />
      <p className="mt-1 font-semibold">{place.name || "Location"}</p>
      <p className="text-xs text-muted-foreground">
        {place.address || position}
      </p>
      <a
        className="message-action"
        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(position)}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        Open in Google Maps
      </a>
    </div>
  );
}

function CopyNumber({ phone, only }: { phone: string; only: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="message-action cursor-pointer"
      onClick={() =>
        void navigator.clipboard?.writeText(phone).then(
          () => setCopied(true),
          () => {},
        )
      }
    >
      <span aria-live="polite">
        {copied ? "Copied" : only ? "Copy number" : `Copy ${phone}`}
      </span>
    </button>
  );
}

function SharedContact({
  contact: { name, phones },
}: {
  contact: NonNullable<MessageDetails["contacts"]>[number];
}) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toUpperCase();
  return (
    <div className="w-72 max-w-full">
      <div className="my-1 flex items-center gap-2.5">
        <span
          aria-hidden="true"
          className="grid size-10 shrink-0 place-items-center rounded-full bg-slate-200 font-semibold"
        >
          {initials || "?"}
        </span>
        <div className="min-w-0">
          <p className="font-semibold break-words">{name || "Contact"}</p>
          {phones.map((phone, index) => (
            <p key={index} className="text-xs text-muted-foreground">
              {phone}
            </p>
          ))}
        </div>
      </div>
      {phones.map((phone, index) => (
        <CopyNumber key={index} phone={phone} only={phones.length === 1} />
      ))}
    </div>
  );
}

/** A place or contacts that the customer shared. */
export function SharedDetails({ details }: { details: MessageDetails }) {
  return (
    <>
      {details.location && <SharedPlace place={details.location} />}
      {details.contacts?.map((contact, index) => (
        <SharedContact key={index} contact={contact} />
      ))}
    </>
  );
}

/** The message that a reply answers. It leads there when that is on screen. */
export function Quote({
  quoted,
  customer,
  loaded,
}: {
  quoted: QuotedMessage;
  customer: string;
  /** Whether the original is in the part of the chat that is loaded. */
  loaded: boolean;
}) {
  const look =
    "mt-1 mb-1.5 block w-full rounded-md border-l-4 border-[#008069] bg-black/5 px-2.5 py-1.5 text-left text-[13px]";
  if (!quoted.id)
    return (
      <p className={`${look} text-muted-foreground`}>
        Original message not available
      </p>
    );
  const text = (
    <>
      <span className="block text-xs font-semibold text-[#00695c]">
        {quoted.direction === "inbound" ? customer : "You"}
      </span>
      <span className="line-clamp-3">
        {formatted(previewText(quoted.body))}
      </span>
    </>
  );
  if (!loaded) return <div className={look}>{text}</div>;
  return (
    <button
      type="button"
      className={`${look} cursor-pointer`}
      onClick={() =>
        document
          .querySelector(`[data-timeline-id="message-${quoted.id}"]`)
          ?.scrollIntoView({ block: "center" })
      }
    >
      {text}
    </button>
  );
}
