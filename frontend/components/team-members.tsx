"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { api, type Member, type Team } from "@/lib/api";

/** Who can use the inbox, with their role, teams and availability. */
export function TeamMembers({
  base,
  members,
  userId,
}: {
  base: string;
  members: Member[];
  userId: string;
}) {
  const [teams, setTeams] = useState<Team[]>([]);
  useEffect(() => {
    let current = true;
    api<Team[]>(`${base}/teams`)
      .then((value) => {
        if (current) setTeams(value);
      })
      // The list is still useful without team names.
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [base]);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-muted-foreground">
          <tr className="border-b">
            {["Member", "Role", "Teams", "Status"].map((heading) => (
              <th key={heading} className="px-3 py-2 font-medium">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.id} className="border-b last:border-0">
              <td className="max-w-72 px-3 py-3 break-words">
                {m.email}
                {m.id === userId && (
                  <span className="text-muted-foreground"> (you)</span>
                )}
              </td>
              <td className="px-3 py-3">
                <Badge variant="outline">{m.role}</Badge>
              </td>
              <td className="px-3 py-3">
                {teams
                  .filter((team) => m.team_ids?.includes(team.id))
                  .map((team) => team.name)
                  .join(", ") || "—"}
              </td>
              <td className="px-3 py-3 whitespace-nowrap">
                <span
                  aria-hidden="true"
                  className={`mr-2 inline-block size-2 rounded-full ${m.available ? "bg-green-500" : "bg-slate-300"}`}
                />
                {m.available
                  ? "Available"
                  : m.offline
                    ? "Offline"
                    : "Outside working hours"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
