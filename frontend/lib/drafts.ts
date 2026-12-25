/** Unsent text and attachments, kept per chat. Memory only: never stored. */
export type Mode = "reply" | "note";
export type Content = { body: string; media: string };
/**
 * What the box held when it was last sent, until the server is known to have it.
 * `key` lets the server recognise the same message if it is sent again. `intact`
 * is false once that text was edited, so it can no longer be told from new text.
 */
export type Sending = Content & { key: string; intact: boolean };
type Draft = Content & { sending?: Sending };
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
  const blank = (content: Draft) =>
    !content.body && !content.media && !content.sending;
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
  const next = { ...chat[mode], ...change };
  if (next.sending && !next.body.startsWith(next.sending.body))
    next.sending = { ...next.sending, intact: false };
  return put(drafts, id, { ...chat, [mode]: next });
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
  const chat = drafts[id] ?? emptyDraft;
  const { sending } = chat[mode];
  return sending?.intact && start < sending.body.length
    ? put(drafts, id, {
        ...chat,
        [mode]: { ...chat[mode], sending: { ...sending, intact: false } },
      })
    : drafts;
}

export function setMode(drafts: Drafts, id: string, mode: Mode): Drafts {
  return put(drafts, id, { ...(drafts[id] ?? emptyDraft), mode });
}

const unchanged = ({ body, media, sending }: Draft) =>
  body === sending?.body && media === sending.media;

/** The earlier attempt's key while nothing has changed, or else a new one. */
export const keyFor = (draft: Draft): string =>
  draft.sending && unchanged(draft) ? draft.sending.key : crypto.randomUUID();

/** An earlier attempt that may have arrived, if the box no longer matches it. */
export const unsettled = (draft: Draft): Sending | undefined =>
  unchanged(draft) ? undefined : draft.sending;

/** Remembers what is being sent, so that anything added meanwhile can stay. */
export function startSend(
  drafts: Drafts,
  id: string,
  mode: Mode,
  key: string,
): Drafts {
  const chat = drafts[id] ?? emptyDraft;
  const { body, media } = chat[mode];
  const sending = { body, media, key, intact: true };
  return put(drafts, id, { ...chat, [mode]: { body, media, sending } });
}

/** Puts back an earlier attempt when the send that replaced it never left. */
export function undoStart(
  drafts: Drafts,
  id: string,
  mode: Mode,
  earlier: Sending,
): Drafts {
  const chat = drafts[id] ?? emptyDraft;
  const intact = earlier.intact && !!chat[mode].sending?.intact;
  return put(drafts, id, {
    ...chat,
    [mode]: { ...chat[mode], sending: { ...earlier, intact } },
  });
}

/**
 * Removes messages the server has, found by their keys, and keeps what was added
 * after them. If the sent text was edited since, all of the draft stays.
 */
export function accept(
  drafts: Drafts,
  id: string,
  keys: (string | null | undefined)[],
): Drafts {
  let next = drafts;
  for (const mode of ["reply", "note"] as const) {
    const chat = next[id] ?? emptyDraft;
    const { sending, body, media } = chat[mode];
    if (!sending || !keys.includes(sending.key)) continue;
    next = put(next, id, {
      ...chat,
      [mode]: sending.intact
        ? {
            body: body.slice(sending.body.length),
            media: media === sending.media ? "" : media,
          }
        : { body, media },
    });
  }
  return next;
}

/** What the chat list shows for a reply that has not been sent. */
export function unsentReply(drafts: Drafts, id: string): string {
  const { body, media } = (drafts[id] ?? emptyDraft).reply;
  return body.trim() ? body : media ? "Attachment" : "";
}
