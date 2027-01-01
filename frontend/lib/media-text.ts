/** The text Relay stores for a file that came without a caption. */
const placeholder = /^\[(image|video|document|audio|sticker) message\]$/;

/** The caption of a file. Empty when it has none. */
export const caption = (body: string) => (placeholder.test(body) ? "" : body);

const names: Record<string, string> = {
  image: "Photo",
  video: "Video",
  document: "Document",
  audio: "Audio",
  sticker: "Sticker",
};

/** One line for the chat list, which names a file as WhatsApp does. */
export const previewText = (body: string) => {
  const kind = placeholder.exec(body)?.[1];
  return kind ? names[kind] : body;
};
