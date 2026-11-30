export type AuditEvent = {
  id: number;
  action: string;
  user_id?: string;
  created_at: string;
};

export function activityText(
  event: AuditEvent,
  members: { id: string; email: string }[],
): string | null {
  try {
    if (event.action.startsWith("assignment ")) {
      const change = JSON.parse(event.action.slice(11));
      if (
        !change ||
        typeof change.from !== "string" ||
        typeof change.to !== "string" ||
        typeof change.actor !== "string"
      )
        return null;
      const actor = change.actor || "a teammate";
      if (typeof change.reason === "string" && change.reason) {
        const action = !change.to
          ? "Conversation routed to the team queue"
          : change.from === change.to
            ? `Conversation kept with ${change.to}`
            : change.from
              ? `Conversation reassigned from ${change.from} to ${change.to}`
              : `Conversation assigned to ${change.to}`;
        return `${action} (${change.reason}).`;
      }
      if (change.from === change.to) return null;
      if (!change.to)
        return `Conversation unassigned from ${change.from} by ${actor}.`;
      return change.from
        ? `Conversation reassigned from ${change.from} to ${change.to} by ${actor}.`
        : `Conversation assigned to ${change.to} by ${actor}.`;
    }
    if (event.action.startsWith("conversation ")) {
      const change = JSON.parse(event.action.slice(13));
      if (change?.status !== "open" && change?.status !== "closed") return null;
      const actor =
        members.find((m) => m.id === event.user_id)?.email || "a teammate";
      return `Conversation ${change.status === "open" ? "reopened" : "closed"} by ${actor}.`;
    }
  } catch {
    // Older or malformed audit records remain available in the history dialog.
  }
  return null;
}
