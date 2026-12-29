import type {
  api,
  Conversation as InboxConversation,
  Member,
  Message as InboxMessage,
  Team,
} from "@/lib/api";

const samples = [
  ["Maya Patel", "That would be great, thank you!", false, true],
  ["Leo Chen", "Is the larger size still available?", true, false],
  ["Amara Okafor", "Could you leave it at the front desk?", true, true],
  ["Noah Williams", "Do you have the tote in olive?", true, false],
  ["Isabel Rivera", "Can I add a gift note to my order?", false, true],
  ["Sofia Rossi", "I've sent the updated address. Thanks!", false, false],
  ["Ethan Brooks", "Just checking if my return arrived.", false, true],
  ["Zara Khan", "Please let me know when it's back.", false, false],
] as const;

const mayaHistory = [
  [
    "inbound",
    "Hi! I ordered the Field Tote last week. Could you check when order #1042 is expected to arrive?",
  ],
  [
    "outbound",
    "Hi Maya! I found your order. It shipped yesterday and should arrive on Friday. I can send you the tracking link here.",
  ],
  [
    "note",
    "Check the warehouse handoff before promising a replacement. Internal reference: NORTHSTAR-ORDERS-REPLACEMENTS-1042-DELIVERY-CONFIRMATION.",
  ],
  ["outbound", "Here is the tracking document for your order."],
] as const;

export const user = { id: "sam", email: "sam@northstar.example" };
export const members: Member[] = [
  {
    ...user,
    name: "Sam Reed",
    role: "owner",
    available: true,
    offline: false,
    offline_until: null,
    work_hours: null,
  },
];
const teams: Team[] = [
  { id: "support", name: "Support", is_default: true, user_ids: [user.id] },
];

function message(
  position: number,
  direction: string,
  body: string,
  created_at: string,
): InboxMessage {
  return {
    position,
    id: String(position),
    direction,
    body,
    created_at,
    state: body.startsWith("Here is the tracking")
      ? "failed"
      : direction === "outbound"
        ? "delivered"
        : "",
    failure: body.startsWith("Here is the tracking")
      ? "The attachment could not be delivered."
      : "",
    media_id: null,
    media_state: body.startsWith("Here is the tracking") ? "pending" : "",
    media_failure: "",
  };
}

export function createPreviewRequest(): typeof api {
  const now = Date.now();
  let position = 0;
  const rows = new Map<string, InboxConversation>();
  const threads = new Map<string, InboxMessage[]>();
  for (const [index, [name, preview, unread, assigned]] of samples.entries()) {
    const id = String(index + 1);
    const latest = now - (index < 6 ? (index + 1) * 900_000 : 22 * 3_600_000);
    const earlier = index === 0 ? mayaHistory : [];
    const history = [...earlier, ["inbound", preview]]
      .map(([direction, body], index, list) =>
        message(
          ++position,
          direction,
          body,
          new Date(latest - (list.length - 1 - index) * 180_000).toISOString(),
        ),
      )
      .reverse();
    const last = history[0];
    threads.set(id, history);
    rows.set(id, {
      id,
      number: index + 1,
      name,
      phone: "120255501" + String(11 + index),
      status: index === 7 ? "closed" : "open",
      assigned_to: assigned ? user.id : null,
      team_id: "support",
      unread: unread ? 1 : 0,
      tags: index === 0 ? ["Shipping"] : [],
      last_inbound: last.created_at,
      updated_at: last.created_at,
      last_message_at: last.created_at,
      last_message_direction: "inbound",
      last_message_state: null,
      preview: last.body,
    });
  }

  function respond(path: string, method: string, body: unknown): unknown {
    const url = new URL(path, "http://preview.local");
    const route = url.pathname.slice("/workspaces/preview/".length);
    if (route === "media" && method === "POST") return { id: "preview-file" };
    if (route === "teams") return teams;
    if (route === "quick-replies" || route === "templates") return [];
    if (route === "conversations/counts") {
      const assigned = url.searchParams.get("assigned");
      const all = [...rows.values()];
      const shown = all.filter(
        (row) =>
          (assigned !== "me" || row.assigned_to === user.id) &&
          (assigned !== "unassigned" || row.assigned_to === null),
      );
      return {
        all: shown.length,
        open: shown.filter((row) => row.status === "open").length,
        unread: shown.filter((row) => row.unread > 0).length,
        closed: shown.filter((row) => row.status === "closed").length,
        badge: all
          .filter((r) => r.assigned_to === null || r.assigned_to === user.id)
          .reduce((total, row) => total + row.unread, 0),
      };
    }
    if (route === "conversations") {
      const status = url.searchParams.get("status");
      const assigned = url.searchParams.get("assigned");
      return [...rows.values()]
        .filter(
          (row) =>
            (!status || row.status === status) &&
            (url.searchParams.get("unread") !== "true" || row.unread > 0) &&
            (assigned !== "me" || row.assigned_to === user.id) &&
            (assigned !== "unassigned" || row.assigned_to === null),
        )
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    }

    const [resource, id, action] = route.split("/");
    const row = rows.get(id);
    const history = threads.get(id);
    if (resource !== "conversations" || !row || !history) {
      throw Error("This action is unavailable in the preview.");
    }
    if (action === "audit") return [];
    if (action === "messages") {
      if (method === "GET") return history.slice();
      if (method === "POST") {
        const { body: text, note } = body as { body: string; note?: boolean };
        const posted = message(
          ++position,
          note ? "note" : "outbound",
          text,
          new Date().toISOString(),
        );
        history.unshift(posted);
        if (!note) {
          rows.set(id, {
            ...row,
            preview: text,
            updated_at: posted.created_at,
            last_message_at: posted.created_at,
            last_message_direction: "outbound",
            last_message_state: "delivered",
          });
        }
        return;
      }
    }
    if (!action && method === "PATCH") {
      const { read, status, assigned_to, team_id, tags, auto } =
        body as Partial<InboxConversation> & { read?: boolean; auto?: boolean };
      rows.set(id, {
        ...row,
        unread: read ? 0 : row.unread,
        status: status ?? row.status,
        team_id: team_id ?? row.team_id,
        tags: tags ?? row.tags,
        assigned_to: auto
          ? user.id
          : assigned_to === undefined
            ? row.assigned_to
            : assigned_to || null,
      });
      return;
    }
    if (!action && method === "GET") return row;
    throw Error("This action is unavailable in the preview.");
  }

  return async <T>(path: string, method = "GET", body?: unknown) =>
    respond(path, method, body) as T;
}
