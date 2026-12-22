/** Enter sends; Shift+Enter and IME composition keep the browser default. */
export function isSendKey(event: {
  key: string;
  shiftKey: boolean;
  isComposing: boolean;
  keyCode: number;
}) {
  // Safari reports the Enter that ends composition only as keyCode 229.
  return (
    event.key === "Enter" &&
    !event.shiftKey &&
    !event.isComposing &&
    event.keyCode !== 229
  );
}

export function canSend(draft: {
  busy: boolean;
  note: boolean;
  windowOpen: boolean;
  uncertain: boolean;
  connected: boolean;
  body: string;
  media: string;
}) {
  if (draft.busy || (!draft.body.trim() && !draft.media)) return false;
  return (
    draft.note || (draft.windowOpen && !draft.uncertain && draft.connected)
  );
}
