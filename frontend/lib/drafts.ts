/** Unsent text and attachments, kept per chat. Memory only: never stored. */
export type Mode = "reply" | "note";
export type Content = { body: string; media: string };
export type ChatDraft = { mode: Mode; reply: Content; note: Content };
export type Drafts = Record<string, ChatDraft>;

const empty: Content = { body: "", media: "" };
export const emptyDraft: ChatDraft = {
  mode: "reply",
  reply: empty,
  note: empty,
};

/** Stores one chat's draft, dropping it once there is nothing to remember. */
function put(drafts: Drafts, id: string, next: ChatDraft): Drafts {
  const others = { ...drafts };
  delete others[id];
  const blank = (content: Content) => !content.body && !content.media;
  return next.mode === "reply" && blank(next.reply) && blank(next.note)
    ? others
    : { ...others, [id]: next };
}

export function edit(
  drafts: Drafts,
  id: string,
  mode: Mode,
  change: Partial<Content>,
): Drafts {
  const chat = drafts[id] ?? emptyDraft;
  return put(drafts, id, { ...chat, [mode]: { ...chat[mode], ...change } });
}

export function setMode(drafts: Drafts, id: string, mode: Mode): Drafts {
  return put(drafts, id, { ...(drafts[id] ?? emptyDraft), mode });
}

/** Clears a sent message, unless the draft changed while it was sending. */
export function clearSent(
  drafts: Drafts,
  id: string,
  mode: Mode,
  sent: Content,
): Drafts {
  const current = (drafts[id] ?? emptyDraft)[mode];
  return current.body === sent.body && current.media === sent.media
    ? edit(drafts, id, mode, empty)
    : drafts;
}

/** What the chat list shows for a reply that has not been sent. */
export function unsentReply(drafts: Drafts, id: string): string {
  const { body, media } = (drafts[id] ?? emptyDraft).reply;
  return body.trim() ? body : media ? "Attachment" : "";
}
