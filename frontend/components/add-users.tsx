"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { api, type Team } from "@/lib/api";
import { defaultHours, type Window } from "@/lib/availability";
import { parsePasted, rowProblems } from "@/lib/invite-rows";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Select, SelectItem } from "@/components/ui/select";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { InboxDialogContent } from "@/components/inbox-dialog";
import { WorkingHours } from "@/components/working-hours";

type Row = {
  key: number;
  name: string;
  email: string;
  hours: Window[] | null;
  error: string;
};

let nextKey = 0;
const blank = (
  name = "",
  email = "",
  hours: Window[] | null = defaultHours(),
): Row => ({ key: nextKey++, name, email, hours, error: "" });

export const agentLimit = 10;

export function AddUsers({
  base,
  teams,
  existingEmails,
  agentsUsed,
  onClose,
  onSent,
}: {
  base: string;
  teams: Team[];
  existingEmails: string[];
  agentsUsed: number;
  onClose: () => void;
  onSent: (count: number) => Promise<void>;
}) {
  const [role, setRole] = useState("agent");
  const [teamIDs, setTeamIDs] = useState(() =>
    teams.filter((t) => t.is_default).map((t) => t.id),
  );
  const [rows, setRows] = useState(() => [blank()]);
  const [shared, setShared] = useState(true);
  const [hours, setHours] = useState<Window[] | null>(defaultHours);
  const [busy, setBusy] = useState(false);
  // Warn about a row only once its email has been left, or after Send.
  const [visited, setVisited] = useState<Set<number>>(() => new Set());
  const [tried, setTried] = useState(false);
  const problems = rowProblems(rows, existingEmails);
  const filled = rows.filter((r) => r.email.trim() || r.name.trim());
  const left = Math.max(agentLimit - agentsUsed, 0);
  const over = role === "agent" ? filled.length - left : 0;
  const change = (key: number, patch: Partial<Row>) =>
    setRows((all) =>
      all.map((r) => (r.key === key ? { ...r, error: "", ...patch } : r)),
    );
  // A valid email clears the warning at once; an unfinished one stays quiet
  // until the person has moved on.
  const shown = (row: Row, index: number) =>
    tried || visited.has(row.key) ? problems[index] : "";
  function paste(index: number, event: React.ClipboardEvent) {
    const text = event.clipboardData.getData("text");
    if (!/[\n\t]/.test(text.trim())) return;
    event.preventDefault();
    setRows((all) => [
      ...all.slice(0, index),
      ...parsePasted(text).map((p) => blank(p.name, p.email)),
      ...all.slice(index + 1),
    ]);
  }
  async function send() {
    setBusy(true);
    let sent = 0;
    const failed: Row[] = [];
    // One at a time, so the server can count places between them.
    for (const row of filled) {
      try {
        await api(`${base}/invitations`, "POST", {
          name: row.name.trim(),
          email: row.email.trim(),
          role,
          team_ids: role === "agent" ? teamIDs : [],
          ...(role === "agent" && {
            work_hours: shared ? hours : row.hours,
          }),
        });
        sent++;
      } catch (e) {
        failed.push({
          ...row,
          error: e instanceof Error ? e.message : "Could not send",
        });
      }
    }
    if (failed.length) setRows(failed);
    if (sent) await onSent(sent);
    setBusy(false);
    if (!failed.length) onClose();
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <InboxDialogContent>
        <DialogHeader>
          <DialogTitle>Add users</DialogTitle>
          <DialogDescription>
            Each person gets an email invitation that expires in 48 hours.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="inbox-dialog-form"
          onSubmit={(e) => {
            e.preventDefault();
            setTried(true);
            if (!problems.some(Boolean)) void send();
          }}
        >
          <div className="inbox-dialog-body space-y-4">
            <div className="space-y-2">
              <label className="flex flex-col gap-2">
                Role
                <Select
                  name="role"
                  aria-label="Invitation role"
                  value={role}
                  onValueChange={setRole}
                >
                  <SelectItem value="agent">Agent</SelectItem>
                  <SelectItem value="admin">Administrator</SelectItem>
                </Select>
              </label>
              <p className="text-xs text-muted-foreground">
                {role === "admin"
                  ? "Administrators manage users, workspace settings and all conversations."
                  : `Agents see only chats assigned to them. ${agentsUsed} of ${agentLimit} agent places used.`}
              </p>
            </div>
            {role === "agent" && (
              <fieldset className="space-y-2">
                <legend className="mb-2 text-sm font-medium">Teams</legend>
                {teams.map((t) => (
                  <label key={t.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="accent-primary"
                      checked={teamIDs.includes(t.id)}
                      onChange={(e) =>
                        setTeamIDs(
                          e.target.checked
                            ? [...teamIDs, t.id]
                            : teamIDs.filter((id) => id !== t.id),
                        )
                      }
                    />
                    {t.name}
                  </label>
                ))}
              </fieldset>
            )}
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">People</p>
              {rows.map((row, index) => (
                <div key={row.key} className="space-y-2">
                  <div className="grid grid-cols-[1fr_1.4fr_auto] items-center gap-2">
                    <Input
                      aria-label={`Full name ${index + 1}`}
                      placeholder="Full name"
                      maxLength={120}
                      value={row.name}
                      onPaste={(e) => paste(index, e)}
                      onChange={(e) =>
                        change(row.key, { name: e.target.value })
                      }
                    />
                    <Input
                      aria-label={`Email ${index + 1}`}
                      placeholder="Email"
                      type="email"
                      required={index === 0 || !!row.name.trim()}
                      maxLength={254}
                      value={row.email}
                      onPaste={(e) => paste(index, e)}
                      onChange={(e) =>
                        change(row.key, { email: e.target.value })
                      }
                      onBlur={() => {
                        if (row.email.trim())
                          setVisited((all) => new Set(all).add(row.key));
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label={`Remove row ${index + 1}`}
                      disabled={rows.length === 1}
                      onClick={() =>
                        setRows(rows.filter((r) => r.key !== row.key))
                      }
                    >
                      <Trash2 size={15} />
                    </Button>
                  </div>
                  {(row.error || shown(row, index)) && (
                    <p role="alert" className="text-xs text-red-800">
                      {row.error || shown(row, index)}
                    </p>
                  )}
                  {role === "agent" && !shared && (
                    <div className="border-l-2 pl-3">
                      <WorkingHours
                        label={`Working hours for ${row.name || row.email || `person ${index + 1}`}`}
                        value={row.hours}
                        onChange={(v) => change(row.key, { hours: v })}
                      />
                    </div>
                  )}
                </div>
              ))}
              <Button
                type="button"
                variant="link"
                className="h-auto self-start p-0"
                onClick={() => setRows([...rows, blank()])}
              >
                + Add another
              </Button>
              <p className="text-xs text-muted-foreground">
                Paste rows from a spreadsheet to fill the list.
              </p>
            </div>
            {role === "agent" && (
              <div className="space-y-2">
                {shared ? (
                  <WorkingHours value={hours} onChange={setHours} />
                ) : (
                  <p className="text-sm font-medium">Working hours</p>
                )}
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="accent-primary"
                    checked={shared}
                    onChange={(e) => {
                      // Start each person from the shared hours.
                      if (!e.target.checked)
                        setRows(rows.map((r) => ({ ...r, hours })));
                      setShared(e.target.checked);
                    }}
                  />
                  Use the same hours for everyone
                </label>
              </div>
            )}
            {over > 0 && (
              <p role="alert" className="text-sm text-amber-900">
                Only {left} agent places are left. Remove {over} to continue.
              </p>
            )}
          </div>
          <Button
            disabled={
              busy ||
              over > 0 ||
              !filled.length ||
              (role === "agent" && !teamIDs.length)
            }
          >
            {busy && <Spinner />}
            {busy
              ? "Sending…"
              : filled.length > 1
                ? `Send ${filled.length} invitations`
                : "Send invitation"}
          </Button>
        </form>
      </InboxDialogContent>
    </Dialog>
  );
}
