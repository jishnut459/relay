/** What Relay stores as the text of a message that came without words. */
const placeholder =
  /^\[(image|video|document|audio|voice|sticker|location|contacts) message\]$/;

/** The words with a file, place or contact. Empty when it has none. */
export const caption = (body: string) => (placeholder.test(body) ? "" : body);

const names: Record<string, string> = {
  image: "Photo",
  video: "Video",
  document: "Document",
  audio: "Audio",
  voice: "Voice message",
  sticker: "Sticker",
  location: "Location",
  contacts: "Contact",
};

/** One line for the chat list, which names a file as WhatsApp does. */
export const previewText = (body: string) => {
  const kind = placeholder.exec(body)?.[1];
  return kind ? names[kind] : body;
};

/** The short label on a document, such as PDF or XLSX. */
export function fileKind(name = "", type = "") {
  const ending = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1];
  return (
    ending ?? (type === "application/pdf" ? "pdf" : "file")
  ).toUpperCase();
}

export function fileSize(bytes: number) {
  const kilobytes = Math.max(1, Math.round(bytes / 1024));
  return kilobytes < 1024
    ? `${kilobytes} KB`
    : `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB`;
}

/** Minutes and seconds. Empty when a recording does not say its length. */
export function playTime(seconds: number) {
  if (!Number.isFinite(seconds)) return "";
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
