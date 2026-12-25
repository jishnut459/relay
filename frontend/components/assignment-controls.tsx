"use client";

import { Button } from "@/components/ui/button";
import { Select, SelectItem } from "@/components/ui/select";
import type { Conversation, Member, Team, User } from "@/lib/api";

/** Who looks after a chat. Shown in a popover, or in a sheet on phones. */
export function AssignmentControls({
  conversation,
  teams,
  members,
  user,
  busy,
  onUpdate,
}: {
  conversation?: Conversation;
  teams: Team[];
  members: Member[];
  user: User;
  busy: boolean;
  onUpdate: (data: {
    assigned_to?: string;
    team_id?: string;
    auto?: boolean;
  }) => Promise<void>;
}) {
  return (
    <>
      <label className="block space-y-2 text-xs">
        Assigned team
        <Select
          aria-label="Assign team"
          value={
            conversation?.team_id || teams.find((t) => t.is_default)?.id || ""
          }
          readOnly={busy}
          onValueChange={(team_id) => onUpdate({ team_id })}
        >
          {teams.map((t) => (
            <SelectItem key={t.id} value={t.id}>
              {t.name}
            </SelectItem>
          ))}
        </Select>
      </label>
      <p className="text-xs font-semibold">Assigned teammate</p>
      <Select
        aria-label="Assign agent"
        value={conversation?.assigned_to || ""}
        readOnly={busy}
        onValueChange={(value) => onUpdate({ assigned_to: value })}
        className="w-full text-xs"
      >
        <SelectItem value="">Unassigned</SelectItem>
        {members
          .filter(
            (member) =>
              member.role !== "agent" ||
              teams.some(
                (t) =>
                  member.team_ids?.includes(t.id) &&
                  (t.is_default || t.id === conversation?.team_id),
              ),
          )
          .map((member) => (
            <SelectItem key={member.id} value={member.id}>
              {member.id === user.id ? "You" : member.email}
              {member.available ? "" : " (away)"}
            </SelectItem>
          ))}
      </Select>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => onUpdate({ auto: true })}
        >
          Auto assign
        </Button>
      </div>
    </>
  );
}
