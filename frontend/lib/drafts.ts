/** Unsent text and attachments, kept per chat. Memory only: never stored. */
export type Mode = "reply" | "note";
export type Content = { body: string; media: string };
/** `sending` is what the box held when sending began, until its text is changed. */
type Draft = Content & { sending?: Content };
export type ChatDraft = { mode: Mode; reply: Draft; note: Draft };
export type Drafts = Record<string, ChatDraft>;

const empty: Draft = { body: "", media: "" };
export const emptyDraft: ChatDraft = {
  mode: "reply",
  reply: empty,
  note: empty,
};

/** Stores one chat's draft, dropping it once there is nothing to remember. */
function put(drafts: Drafts, id: string, next: ChatDraft): Drafts {
  const others = { ...drafts };
  delete others[id];
  const blank = (content: Draft) => !content.body && !content.media;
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
  const { sending, ...next } = { ...chat[mode], ...change };
  const intact = sending && next.body.startsWith(sending.body);
  return put(drafts, id, {
    ...chat,
    [mode]: intact ? { ...next, sending } : next,
  });
}

/**
 * Call before text is entered at `start`. Typing over a sent message can begin
 * with the same letters, which the text alone does not show.
 */
export function editedAt(
  drafts: Drafts,
  id: string,
  mode: Mode,
  start: number,
): Drafts {
  const { sending } = (drafts[id] ?? emptyDraft)[mode];
  return sending && start < sending.body.length
    ? endSend(drafts, id, mode, false)
    : drafts;
}

export function setMode(drafts: Drafts, id: string, mode: Mode): Drafts {
  return put(drafts, id, { ...(drafts[id] ?? emptyDraft), mode });
}

/** Remembers what is being sent, so that anything added meanwhile can stay. */
export function startSend(drafts: Drafts, id: string, mode: Mode): Drafts {
  const chat = drafts[id] ?? emptyDraft;
  const { body, media } = chat[mode];
  const sending = { body, media };
  return put(drafts, id, { ...chat, [mode]: { body, media, sending } });
}

/**
 * Removes a message once it was `accepted`, keeping what was added after it. If
 * its text was changed while it was sending, or sending failed, all of it stays.
 */
export function endSend(
  drafts: Drafts,
  id: string,
  mode: Mode,
  accepted: boolean,
): Drafts {
  const chat = drafts[id] ?? emptyDraft;
  const { sending, body, media } = chat[mode];
  if (!sending) return drafts;
  return put(drafts, id, {
    ...chat,
    [mode]: accepted
      ? {
          body: body.slice(sending.body.length),
          media: media === sending.media ? "" : media,
        }
      : { body, media },
  });
}

/** What the chat list shows for a reply that has not been sent. */
export function unsentReply(drafts: Drafts, id: string): string {
  const { body, media } = (drafts[id] ?? emptyDraft).reply;
  return body.trim() ? body : media ? "Attachment" : "";
}
