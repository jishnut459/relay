export type QuickReply = {
  id: string;
  name: string;
  body: string;
  media_id: string;
  content_type: string;
  use_count: number;
  updated_at: string;
};

// Only recognize a slash command at a word boundary before the cursor.
export function slashQuery(value: string, cursor: number) {
  const match = /(?:^|\s)\/([^\n/]*)$/.exec(value.slice(0, cursor));
  return match
    ? { start: cursor - match[1].length - 1, end: cursor, query: match[1] }
    : null;
}

export function matchingReplies(replies: QuickReply[], query: string) {
  const search = query.toLocaleLowerCase().trim();
  return replies.filter((reply) =>
    `${reply.name} ${reply.body}`.toLocaleLowerCase().includes(search),
  );
}

export function renderQuickReply(body: string, values: Record<string, string>) {
  const missing: string[] = [];
  const text = body.replace(/#?\{\{([^{}]+)\}\}/g, (token, name: string) => {
    const value = Object.prototype.hasOwnProperty.call(values, name.trim())
      ? values[name.trim()]
      : undefined;
    if (!value) {
      missing.push(name.trim());
      return token;
    }
    return value;
  });
  return { text, missing: [...new Set(missing)] };
}

export function insertQuickReply(
  draft: string,
  text: string,
  range: { start: number; end: number } | null,
) {
  return range
    ? {
        text: draft.slice(0, range.start) + text + draft.slice(range.end),
        cursor: range.start + text.length,
      }
    : { text, cursor: text.length };
}
