"use client";

import { useCallback, useEffect, useState, useRef } from "react";
import {
  Plus,
  Search,
  Users,
  UserPlus,
  Pencil,
  Trash2,
  Mail,
} from "lucide-react";
import {
  api,
  type Member,
  type Team,
  type Invitation,
  type Workspace,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectItem } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { InboxDialogContent } from "@/components/inbox-dialog";
import { TeamRouting } from "@/components/team-routing";

type AccessDraft = {
  name: string;
  email: string;
  role: string;
  team_ids: string[];
  assigned_only: boolean;
};

export function UserManagement({
  base,
  workspace,
  userId,
  revision,
  onChanged,
}: {
  base: string;
  workspace: Workspace;
  userId: string;
  revision: number;
  onChanged: () => Promise<void>;
}) {
  const [tab, setTab] = useState("users"),
    [search, setSearch] = useState("");
  const [members, setMembers] = useState<Member[]>([]),
    [teams, setTeams] = useState<Team[]>([]),
    [invitations, setInvitations] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [editor, setEditor] = useState<{
    id?: string;
    draft: AccessDraft;
  } | null>(null);
  const [teamEditor, setTeamEditor] = useState<{
    id?: string;
    name: string;
  } | null>(null);
  const [routingTeam, setRoutingTeam] = useState<Team | null>(null);
  const [removal, setRemoval] = useState<{
    kind: "member" | "invitation";
    id: string;
    label: string;
  } | null>(null);
  const admin = workspace.role !== "agent";
  const requests = useRef(0);
  const load = useCallback(async () => {
    const [m, t, i] = await Promise.all([
      api<Member[]>(`${base}/members`),
      api<Team[]>(`${base}/teams`),
      api<Invitation[]>(`${base}/invitations`),
    ]);
    return { m, t, i };
  }, [base]);
  useEffect(() => {
    if (!admin) return;
    let current = true;
    const request = ++requests.current;
    load()
      .then(({ m, t, i }) => {
        if (current && request === requests.current) {
          setMembers(m);
          setTeams(t);
          setInvitations(i);
          setError("");
        }
      })
      .catch((e) => {
        if (current && request === requests.current) setError(e.message);
      })
      .finally(() => {
        if (current && request === requests.current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [load, admin, revision]);
  async function mutate(fn: () => Promise<void>, message: string) {
    requests.current++;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      const request = ++requests.current;
      const { m, t, i } = await load();
      if (request === requests.current) {
        setMembers(m);
        setTeams(t);
        setInvitations(i);
      }
      await onChanged();
      setNotice(message);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not save changes. Please retry.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (!admin)
    return <p role="alert">Only owners and administrators can manage users.</p>;
  const query = search.trim().toLowerCase();
  const teamNames = (ids: string[] | undefined) =>
    teams
      .filter((t) => ids?.includes(t.id))
      .map((t) => t.name)
      .join(", ") || "Default team";
  const editorError = error && (editor || teamEditor || removal);
  return (
    <section
      aria-label="User Management"
      className="min-w-0 w-full max-w-6xl space-y-6 overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">People and access</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Invite your team and choose who can access each conversation.
          </p>
        </div>
        <Button
          onClick={() => {
            setError("");
            setEditor({
              draft: {
                name: "",
                email: "",
                role: "agent",
                team_ids: teams.filter((t) => t.is_default).map((t) => t.id),
                assigned_only: false,
              },
            });
          }}
          disabled={loading || busy}
        >
          <UserPlus size={16} />
          Add user
        </Button>
      </div>
      <div className="flex flex-wrap gap-3 items-center border-b pb-3">
        <Button
          variant={tab === "users" ? "secondary" : "ghost"}
          aria-pressed={tab === "users"}
          onClick={() => setTab("users")}
        >
          <Users size={16} />
          Users
        </Button>
        <Button
          variant={tab === "teams" ? "secondary" : "ghost"}
          aria-pressed={tab === "teams"}
          onClick={() => setTab("teams")}
        >
          <Users size={16} />
          Teams
        </Button>
        <div className="relative ml-auto">
          <Search
            size={15}
            className="absolute left-3 top-3 text-muted-foreground"
          />
          <Input
            aria-label="Search users and teams"
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email or role"
          />
        </div>
      </div>
      {error && !editorError && (
        <p role="alert" className="text-sm text-red-800">
          {error}
          <Button
            variant="link"
            onClick={() => mutate(async () => {}, "User list refreshed")}
          >
            Retry
          </Button>
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-primary">
          {notice}
        </p>
      )}
      {loading ? (
        <p>Loading your team…</p>
      ) : tab === "users" ? (
        <>
          <div className="min-w-0 max-w-full rounded-xl border overflow-x-auto">
            <table className="w-full text-sm text-left">
              <caption className="sr-only">Workspace users</caption>
              <thead className="bg-muted/50">
                <tr>
                  {["User", "Role", "Teams", "Chat visibility", "Actions"].map(
                    (h) => (
                      <th className="p-4 font-medium" key={h}>
                        {h}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {members
                  .filter((m) =>
                    `${m.name} ${m.email} ${m.role}`
                      .toLowerCase()
                      .includes(query),
                  )
                  .map((m) => (
                    <tr key={m.id} className="border-t">
                      <td className="p-4">
                        <p className="font-medium">
                          {m.name || m.email.split("@")[0]}
                          {m.id === userId ? " (you)" : ""}
                        </p>
                        <p className="text-xs text-muted-foreground break-all">
                          {m.email}
                        </p>
                        <span className="text-xs text-muted-foreground">
                          {m.available ? "Available" : "Away"}
                        </span>
                      </td>
                      <td className="p-4">
                        <Badge variant="outline">
                          {m.role === "admin"
                            ? "Administrator"
                            : m.role === "agent"
                              ? "Agent"
                              : "Owner"}
                        </Badge>
                      </td>
                      <td className="p-4 max-w-56 break-words">
                        {m.role !== "agent"
                          ? "All teams"
                          : teamNames(m.team_ids)}
                      </td>
                      <td className="p-4">
                        {m.role !== "agent"
                          ? "All conversations"
                          : m.assigned_only
                            ? "Assigned conversations only"
                            : "Team conversations"}
                      </td>
                      <td className="p-4">
                        {m.role === "owner" ? (
                          <span className="text-xs text-muted-foreground">
                            Workspace owner
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Edit ${m.email}`}
                              disabled={busy}
                              onClick={() => {
                                setError("");
                                setEditor({
                                  id: m.id,
                                  draft: {
                                    name: m.name || m.email.split("@")[0],
                                    email: m.email,
                                    role: m.role,
                                    team_ids: m.team_ids || [],
                                    assigned_only: !!m.assigned_only,
                                  },
                                });
                              }}
                            >
                              <Pencil size={14} />
                              Edit
                            </Button>
                            {m.id !== userId && (
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={`Remove ${m.email}`}
                                disabled={busy}
                                onClick={() => {
                                  setError("");
                                  setRemoval({
                                    kind: "member",
                                    id: m.id,
                                    label: m.email,
                                  });
                                }}
                              >
                                <Trash2 size={14} />
                              </Button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <div className="space-y-3">
            <h3 className="font-semibold flex items-center gap-2">
              <Mail size={16} />
              Pending invitations
            </h3>
            {!invitations.length && (
              <p className="text-sm text-muted-foreground">
                Invited teammates will appear here until they join.
              </p>
            )}
            {invitations
              .filter((i) =>
                `${i.name} ${i.email} ${i.role}`.toLowerCase().includes(query),
              )
              .map((i) => (
                <div
                  key={i.id}
                  className="rounded-xl border p-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-sm break-all">
                      {i.name} · {i.email}
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {i.role === "admin" ? "Administrator" : "Agent"} ·{" "}
                      {teamNames(i.team_ids)} ·{" "}
                      {i.assigned_only
                        ? "Assigned conversations only"
                        : "Team conversations"}
                    </p>
                    <p className="text-xs mt-1">
                      <Badge variant="outline">{i.status}</Badge>{" "}
                      {i.status === "expired" ? "Expired" : "Expires"}{" "}
                      {new Date(i.expires_at).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      aria-label={`Resend invitation to ${i.email}`}
                      onClick={() =>
                        mutate(
                          () =>
                            api(
                              `${base}/invitations/${i.id}/resend`,
                              "POST",
                              {},
                            ),
                          `Invitation resent to ${i.email}`,
                        )
                      }
                    >
                      Resend
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      aria-label={`Revoke invitation to ${i.email}`}
                      onClick={() => {
                        setError("");
                        setRemoval({
                          kind: "invitation",
                          id: i.id,
                          label: i.email,
                        });
                      }}
                    >
                      Revoke
                    </Button>
                  </div>
                </div>
              ))}
          </div>
        </>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-3">
            <p className="text-sm text-muted-foreground">
              Default-team agents can access all chats. Other agents see their
              teams’ chats.
            </p>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                setError("");
                setTeamEditor({ name: "" });
              }}
            >
              <Plus size={16} />
              Add team
            </Button>
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            {teams
              .filter((t) => t.name.toLowerCase().includes(query))
              .map((t) => (
                <article className="rounded-xl border p-5 space-y-3" key={t.id}>
                  <div className="flex justify-between items-center gap-2">
                    <h3 className="font-semibold">{t.name}</h3>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={`Routing for ${t.name}`}
                        onClick={() => setRoutingTeam(t)}
                      >
                        Routing
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Edit team ${t.name}`}
                        onClick={() => {
                          setError("");
                          setTeamEditor({ id: t.id, name: t.name });
                        }}
                      >
                        <Pencil size={14} />
                        Edit
                      </Button>
                    </div>
                  </div>
                  {t.is_default && (
                    <Badge variant="secondary">
                      Default team · all conversations
                    </Badge>
                  )}
                  <p className="text-sm text-muted-foreground">
                    {members
                      .filter((m) => t.user_ids.includes(m.id))
                      .map((m) => m.name || m.email)
                      .join(", ") || "No members yet"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Choose teams when adding or editing a user.
                  </p>
                </article>
              ))}
          </div>
        </div>
      )}
      {routingTeam && (
        <TeamRouting
          key={routingTeam.id}
          url={`${base}/teams/${routingTeam.id}/routing`}
          team={routingTeam.name}
          timezone={workspace.profile?.timezone}
          onClose={(saved) => {
            setRoutingTeam(null);
            if (saved) {
              setError("");
              setNotice("Routing saved");
            }
          }}
        />
      )}
      <Dialog
        open={!!editor}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setEditor(null);
            setError("");
          }
        }}
      >
        <InboxDialogContent>
          <DialogHeader>
            <DialogTitle>{editor?.id ? "Edit user" : "Add user"}</DialogTitle>
            <DialogDescription>
              {editor?.id
                ? "Update this teammate’s role and conversation access."
                : "We’ll email an invitation to join this workspace. It expires in 48 hours."}
            </DialogDescription>
          </DialogHeader>
          {editor && (
            <form
              className="inbox-dialog-form"
              onSubmit={(e) => {
                e.preventDefault();
                const { id, draft } = editor;
                mutate(
                  async () => {
                    await api(
                      id ? `${base}/members/${id}` : `${base}/invitations`,
                      id ? "PATCH" : "POST",
                      draft,
                    );
                    setEditor(null);
                  },
                  id
                    ? "User access updated"
                    : `Invitation sent to ${draft.email}`,
                );
              }}
            >
              <div className="inbox-dialog-body space-y-4">
                <label className="block space-y-2">
                  Full name
                  <Input
                    name="name"
                    required
                    maxLength={120}
                    value={editor.draft.name}
                    onChange={(e) =>
                      setEditor({
                        ...editor,
                        draft: { ...editor.draft, name: e.target.value },
                      })
                    }
                  />
                </label>
                <label className="block space-y-2">
                  Teammate email
                  <Input
                    name="email"
                    type="email"
                    required
                    maxLength={254}
                    disabled={!!editor.id}
                    value={editor.draft.email}
                    onChange={(e) =>
                      setEditor({
                        ...editor,
                        draft: { ...editor.draft, email: e.target.value },
                      })
                    }
                  />
                </label>
                <label className="block space-y-2">
                  Role
                  <Select
                    name="role"
                    aria-label="Invitation role"
                    value={editor.draft.role}
                    onValueChange={(role) =>
                      setEditor({
                        ...editor,
                        draft: {
                          ...editor.draft,
                          role,
                          assigned_only:
                            role === "agent" && editor.draft.assigned_only,
                        },
                      })
                    }
                  >
                    <SelectItem value="agent">Agent</SelectItem>
                    <SelectItem value="admin">Administrator</SelectItem>
                  </Select>
                </label>
                <p className="text-xs text-muted-foreground">
                  {editor.draft.role === "admin"
                    ? "Administrators manage users, workspace settings and all conversations."
                    : "Agents handle conversations, use saved replies and add private notes."}
                </p>
                {editor.draft.role === "agent" && (
                  <>
                    <fieldset className="space-y-2">
                      <legend className="text-sm font-medium mb-2">
                        Teams
                      </legend>
                      {teams.map((t) => (
                        <label
                          key={t.id}
                          className="flex gap-2 items-start text-sm"
                        >
                          <input
                            type="checkbox"
                            className="accent-primary"
                            checked={editor.draft.team_ids.includes(t.id)}
                            onChange={(e) =>
                              setEditor({
                                ...editor,
                                draft: {
                                  ...editor.draft,
                                  team_ids: e.target.checked
                                    ? [...editor.draft.team_ids, t.id]
                                    : editor.draft.team_ids.filter(
                                        (id) => id !== t.id,
                                      ),
                                },
                              })
                            }
                          />
                          <span>
                            {t.name}
                            {t.is_default ? " — access all conversations" : ""}
                          </span>
                        </label>
                      ))}
                      <p className="text-xs text-muted-foreground">
                        Choose one or more teams.
                      </p>
                    </fieldset>
                    <label className="flex gap-2 items-start text-sm">
                      <input
                        type="checkbox"
                        className="accent-primary"
                        checked={editor.draft.assigned_only}
                        onChange={(e) =>
                          setEditor({
                            ...editor,
                            draft: {
                              ...editor.draft,
                              assigned_only: e.target.checked,
                            },
                          })
                        }
                      />
                      <span>View only assigned conversations</span>
                    </label>
                  </>
                )}
              </div>
              {editorError && (
                <p role="alert" className="text-sm text-red-800">
                  {error}
                </p>
              )}
              <Button
                disabled={
                  busy ||
                  (editor.draft.role === "agent" &&
                    !editor.draft.team_ids.length)
                }
              >
                {busy ? "Saving…" : editor.id ? "Save user" : "Send invitation"}
              </Button>
            </form>
          )}
        </InboxDialogContent>
      </Dialog>
      <Dialog
        open={!!teamEditor}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setTeamEditor(null);
            setError("");
          }
        }}
      >
        <InboxDialogContent>
          <DialogHeader>
            <DialogTitle>
              {teamEditor?.id ? "Edit team" : "Add team"}
            </DialogTitle>
            <DialogDescription>
              Group agents so conversations reach the right people.
            </DialogDescription>
          </DialogHeader>
          {teamEditor && (
            <form
              className="inbox-dialog-form"
              onSubmit={(e) => {
                e.preventDefault();
                const draft = teamEditor;
                mutate(async () => {
                  await api(
                    draft.id ? `${base}/teams/${draft.id}` : `${base}/teams`,
                    draft.id ? "PATCH" : "POST",
                    { name: draft.name },
                  );
                  setTeamEditor(null);
                }, "Team saved");
              }}
            >
              <div className="inbox-dialog-body">
                <label className="block space-y-2">
                  Team name
                  <Input
                    required
                    maxLength={120}
                    value={teamEditor.name}
                    onChange={(e) =>
                      setTeamEditor({ ...teamEditor, name: e.target.value })
                    }
                  />
                </label>
              </div>
              {editorError && (
                <p role="alert" className="text-red-800 text-sm">
                  {error}
                </p>
              )}
              <Button disabled={busy}>Save team</Button>
            </form>
          )}
        </InboxDialogContent>
      </Dialog>
      <Dialog
        open={!!removal}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setRemoval(null);
            setError("");
          }
        }}
      >
        <InboxDialogContent>
          <DialogHeader>
            <DialogTitle>
              {removal?.kind === "member"
                ? "Remove user?"
                : "Revoke invitation?"}
            </DialogTitle>
            <DialogDescription>
              {removal?.kind === "member"
                ? `${removal.label} will lose access to this workspace. Their conversations will become unassigned.`
                : `The invitation link for ${removal?.label} will stop working.`}
            </DialogDescription>
          </DialogHeader>
          {editorError && (
            <p role="alert" className="text-sm text-red-800">
              {error}
            </p>
          )}
          <Button
            disabled={busy}
            onClick={() => {
              if (removal) {
                const item = removal;
                mutate(
                  async () => {
                    await api(
                      `${base}/${item.kind === "member" ? "members" : "invitations"}/${item.id}`,
                      "DELETE",
                    );
                    setRemoval(null);
                  },
                  item.kind === "member"
                    ? "User removed"
                    : "Invitation revoked",
                );
              }
            }}
          >
            Confirm {removal?.kind === "member" ? "removal" : "revoke"}
          </Button>
        </InboxDialogContent>
      </Dialog>
    </section>
  );
}
