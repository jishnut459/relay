"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  MessageCircle,
  Inbox as InboxIcon,
  Workflow,
  Settings,
  LogOut,
  Plus,
  ArrowUpRight,
  Radio,
  Check,
  Users,
  Building2,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  api,
  type User,
  type Workspace,
  type Connection,
  type Member,
} from "@/lib/api";
import { Inbox } from "@/components/inbox";
import { Automation } from "@/components/automation";

type Run = (fn: () => Promise<void>) => Promise<void>;
function notifySessionChange() {
  window.dispatchEvent(new Event("relay-session-change"));
}
export default function Home() {
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true),
    [workspaces, setWorkspaces] = useState<Workspace[]>([]),
    [wid, setWid] = useState(""),
    [view, setView] = useState("inbox"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0),
    [live, setLive] = useState(false),
    [connection, setConnection] = useState<Connection | null>(null),
    [members, setMembers] = useState<Member[]>([]),
    [invite, setInvite] = useState("");
  const workspace = workspaces.find((w) => w.id === wid);
  const base = `/workspaces/${wid}`;
  const run: Run = async (fn) => {
    setError("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operation failed");
    } finally {
      setBusy(false);
    }
  };
  const loadWorkspaces = useCallback(async () => {
    const ws = await api<Workspace[]>("/workspaces");
    setWorkspaces(ws);
    setWid((old) =>
      ws.some((w) => w.id === old)
        ? old
        : ws.find((w) => w.id === localStorage.getItem("workspace"))?.id ||
          ws[0]?.id ||
          "",
    );
  }, []);
  useEffect(() => {
    // Tabs share the session cookie. Reload peers after login/logout so an old
    // owner screen cannot keep offering actions under a new agent session.
    const channel = new BroadcastChannel("relay-session");
    channel.onmessage = () => location.reload();
    const notifyPeers = () => channel.postMessage("changed");
    window.addEventListener("relay-session-change", notifyPeers);
    return () => {
      window.removeEventListener("relay-session-change", notifyPeers);
      channel.close();
    };
  }, []);
  useEffect(() => {
    setInvite(new URLSearchParams(location.search).get("invite") || "");
    api<User>("/auth/session")
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (user) loadWorkspaces().catch((e) => setError(e.message));
  }, [user, loadWorkspaces]);
  const refresh = useCallback(async () => {
    if (!wid) return;
    const [c, m] = await Promise.all([
      api<Connection>(`${base}/connection`),
      api<Member[]>(`${base}/members`),
    ]);
    setConnection(c);
    setMembers(m);
  }, [wid, base]);
  useEffect(() => {
    setConnection(null);
    if (wid) {
      localStorage.setItem("workspace", wid);
      refresh().catch((e) => setError(e.message));
      const es = new EventSource(`/api/v1${base}/events`);
      es.onopen = () => setLive(true);
      es.onmessage = () => setRevision((n) => n + 1);
      es.onerror = () => setLive(false);
      return () => {
        es.close();
        setLive(false);
      };
    }
  }, [wid, base, refresh]);
  useEffect(() => {
    if (wid && revision > 0) refresh().catch((e) => setError(e.message));
  }, [wid, revision, refresh]);
  const create = async (name: string) => {
    const w = await api<{ id: string }>("/workspaces", "POST", { name });
    await loadWorkspaces();
    setWid(w.id);
    setView("settings");
  };
  if (loading)
    return (
      <main className="grid min-h-screen place-items-center text-sm text-muted-foreground">
        Opening your workspace…
      </main>
    );
  if (!user) return <Auth onAuth={setUser} />;
  return (
    <div className="workspace-shell">
      <aside className="sidebar bg-white border-r p-6 flex flex-col gap-6">
        <div className="brand flex items-center gap-2 mb-6">
          <span className="rounded-xl bg-primary text-white p-2">
            <MessageCircle size={22} />
          </span>
          <span className="font-bold text-xl tracking-tight">
            Relay<span className="text-primary">.</span>
          </span>
        </div>
        <div className="text-[10px] uppercase tracking-[.18em] text-muted-foreground desktop-label">
          Your workspace
        </div>
        <nav className="space-y-1">
          {[
            ["inbox", "Shared inbox", InboxIcon],
            ["automation", "Automation", Workflow],
            ["settings", "Workspace", Settings],
          ].map(([id, label, Icon]) => (
            <Button
              key={id as string}
              variant={view === id ? "secondary" : "ghost"}
              className="w-full max-[720px]:w-auto justify-start gap-3"
              onClick={() => setView(id as string)}
            >
              {typeof Icon !== "string" && <Icon size={17} />}
              <span>{label as string}</span>
            </Button>
          ))}
        </nav>
        <div className="sidebar-bottom mt-auto space-y-5">
          <div className="rounded-xl bg-muted/70 p-4 text-xs leading-relaxed">
            <Radio size={17} className="mb-2 text-primary" />
            <strong>One team. Every conversation.</strong>
            <p className="mt-1 text-muted-foreground">
              Keep your customers close and your team in sync.
            </p>
          </div>
          <div className="border-t pt-4">
            <p className="text-xs truncate mb-2" title={user.email}>
              {user.email}
            </p>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                run(async () => {
                  await api("/auth/logout", "POST", {});
                  notifySessionChange();
                  setUser(null);
                  setWorkspaces([]);
                  setWid("");
                })
              }
            >
              <LogOut size={14} /> Sign out
            </Button>
          </div>
        </div>
      </aside>
      <main className="min-w-0">
        <header className="bg-white/80 border-b px-5 md:px-8 h-20 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <select
              aria-label="Switch workspace"
              value={wid}
              onChange={(e) => {
                setWid(e.target.value);
                setView("inbox");
              }}
              className="max-w-52 font-medium"
            >
              {!workspaces.length && <option>No workspace</option>}
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
            <CreateWorkspace create={create} run={run} busy={busy} />
          </div>
          <div className="flex items-center gap-4">
            <span className="text-xs text-muted-foreground flex items-center gap-2">
              <i
                className={`h-2 w-2 rounded-full ${live ? "bg-emerald-500" : "bg-amber-400"}`}
              />
              {live ? "Live updates" : "Reconnecting"}
            </span>
            <Badge variant="outline" className="hidden sm:inline-flex">
              {workspace?.role || "New account"}
            </Badge>
            <Button
              className="sm:hidden"
              variant="ghost"
              size="icon"
              aria-label="Sign out"
              onClick={() =>
                run(async () => {
                  await api("/auth/logout", "POST", {});
                  notifySessionChange();
                  setUser(null);
                  setWorkspaces([]);
                  setWid("");
                })
              }
            >
              <LogOut size={16} />
            </Button>
          </div>
        </header>
        <div className="px-4 py-6 md:px-8">
          <div className="flex items-start justify-between gap-4 mb-6">
            <div>
              <p className="text-xs font-medium uppercase tracking-[.15em] text-muted-foreground mb-2">
                Customer conversations, together
              </p>
              <h1 className="text-3xl font-semibold">
                {view === "inbox"
                  ? "Shared inbox"
                  : view === "automation"
                    ? "Automation studio"
                    : "Your workspace"}
              </h1>
              <p className="text-sm text-muted-foreground mt-2">
                {view === "inbox"
                  ? "A little more personal. A lot more organized."
                  : view === "automation"
                    ? "Give every customer a warm welcome, then bring in your team."
                    : "Set up your business, invite teammates and connect WhatsApp."}
              </p>
            </div>
            {connection?.mode === "fake" &&
              connection.status === "connected" && (
                <FakeMessage base={base} run={run} busy={busy} />
              )}
          </div>
          {error && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800 flex justify-between"
            >
              {error}
              <button aria-label="Dismiss error" onClick={() => setError("")}>
                ×
              </button>
            </div>
          )}
          {invite && (
            <Card className="mb-4">
              <CardContent className="pt-5 flex items-center justify-between gap-4">
                <p className="text-sm">
                  You have a team invitation. Accept it using the invited email.
                </p>
                <Button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await api("/invitations/accept", "POST", {
                        token: invite,
                      });
                      setInvite("");
                      history.replaceState(null, "", "/");
                      await loadWorkspaces();
                    })
                  }
                >
                  Accept invitation
                </Button>
              </CardContent>
            </Card>
          )}
          {!workspace ? (
            <Card className="mx-auto max-w-lg mt-16">
              <CardHeader>
                <Building2 className="text-primary mb-3" />
                <CardTitle>Make room for great support</CardTitle>
                <CardDescription>
                  Create your first workspace to get started.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const name = String(
                      new FormData(e.currentTarget).get("name"),
                    );
                    run(() => create(name));
                  }}
                  className="space-y-4"
                >
                  <Input
                    name="name"
                    aria-label="Workspace name"
                    placeholder="Your business name"
                    required
                    maxLength={120}
                  />
                  <Button disabled={busy} type="submit">
                    Create workspace <ChevronRight size={16} />
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : view === "settings" ? (
            <WorkspaceSettings
              key={wid}
              userId={user.id}
              workspace={workspace}
              connection={connection}
              members={members}
              base={base}
              run={run}
              busy={busy}
              refresh={async () => {
                await refresh();
                await loadWorkspaces();
              }}
            />
          ) : view === "automation" ? (
            <Automation
              key={wid}
              base={base}
              admin={workspace.role === "owner" || workspace.role === "admin"}
              run={run}
              busy={busy}
            />
          ) : (
            <>
              <div className="flex items-center gap-2 mb-4">
                <Badge
                  variant={
                    connection?.status === "connected" ? "secondary" : "outline"
                  }
                >
                  {connection?.status === "connected"
                    ? `${connection.mode === "fake" ? "Simulated" : "Meta"} WhatsApp connected`
                    : "WhatsApp disconnected"}
                </Badge>
                {connection?.status !== "connected" && (
                  <Button
                    variant="link"
                    size="sm"
                    onClick={() => setView("settings")}
                  >
                    Finish setup <ArrowUpRight size={14} />
                  </Button>
                )}
              </div>
              <Inbox
                key={wid}
                base={base}
                user={user}
                members={members}
                revision={revision}
                connected={connection?.status === "connected"}
                run={run}
                busy={busy}
              />
            </>
          )}
        </div>
      </main>
    </div>
  );
}

function Auth({ onAuth }: { onAuth: (u: User) => void }) {
  const [mode, setMode] = useState("login"),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [token, setToken] = useState("");
  useEffect(() => {
    const t = new URLSearchParams(location.search).get("reset");
    if (t) {
      setToken(t);
      setMode("confirm");
    }
  }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const d = new FormData(e.currentTarget),
      email = String(d.get("email") || ""),
      password = String(d.get("password") || "");
    try {
      if (mode === "reset") {
        await api("/auth/password-reset", "POST", { email });
        setNotice(
          "If the account exists, a reset link is on its way. Local emails appear in Mailpit.",
        );
      } else if (mode === "confirm") {
        await api("/auth/password-reset/confirm", "POST", { token, password });
        notifySessionChange();
        history.replaceState(null, "", "/");
        setMode("login");
        setNotice("Password updated. Sign in with your new password.");
      } else {
        if (mode === "signup")
          await api("/auth/signup", "POST", { email, password });
        await api("/auth/login", "POST", { email, password });
        notifySessionChange();
        onAuth(await api<User>("/auth/session"));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign in failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="hidden lg:flex bg-[#173f30] text-white p-16 flex-col justify-between">
        <div className="flex gap-3 items-center text-2xl font-semibold">
          <MessageCircle /> Relay.
        </div>
        <div>
          <Badge className="bg-white/10 text-emerald-100 border-white/20 mb-6">
            BUILT FOR HUMAN CONNECTION
          </Badge>
          <h1 className="text-5xl leading-tight max-w-lg">
            Great conversations.
            <br />
            Happier customers.
          </h1>
          <p className="text-emerald-100/70 mt-6 text-lg max-w-sm">
            Your WhatsApp inbox, your whole team, and a helping hand from
            automation.
          </p>
          <div className="mt-12 rounded-2xl bg-white/10 border border-white/10 p-6 max-w-sm">
            <div className="flex gap-3 items-center mb-5">
              <span className="bg-emerald-200/20 p-2 rounded-full">
                <Users size={19} />
              </span>
              <div>
                <strong className="text-sm">All together now</strong>
                <p className="text-xs text-emerald-100/60">
                  A shared space for your team
                </p>
              </div>
            </div>
            <div className="rounded-xl rounded-bl-none bg-white text-[#173f30] p-4 text-sm w-fit">
              Hi! Can someone help with my order?
            </div>
            <div className="rounded-xl rounded-br-none bg-emerald-200/20 p-4 text-sm ml-8 mt-3">
              Of course. You’re in the right place. ✓✓
            </div>
          </div>
        </div>
        <p className="text-xs text-emerald-100/50">
          Thoughtful support starts with a conversation.
        </p>
      </section>
      <section className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="lg:hidden mb-10 flex gap-2 items-center font-bold text-2xl text-primary">
            <MessageCircle />
            Relay.
          </div>
          <h2 className="text-3xl font-semibold">
            {mode === "signup"
              ? "Your team starts here"
              : mode === "reset"
                ? "Forgot your password?"
                : mode === "confirm"
                  ? "Choose a new password"
                  : "Welcome back"}
          </h2>
          <p className="text-muted-foreground text-sm mt-3 mb-8">
            {mode === "signup"
              ? "Create an account. Bring your conversations together."
              : mode === "login"
                ? "Sign in to pick up the conversation."
                : "We’ll help you get back to your workspace."}
          </p>
          <form onSubmit={submit} className="space-y-5">
            {mode !== "confirm" && (
              <div className="space-y-2">
                <label htmlFor="email">Work email</label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  placeholder="you@yourbusiness.com"
                  autoComplete="email"
                  required
                  maxLength={254}
                />
              </div>
            )}
            {mode !== "reset" && (
              <div className="space-y-2">
                <label htmlFor="password">Password</label>
                <Input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete={
                    mode === "login" ? "current-password" : "new-password"
                  }
                  required
                  minLength={mode === "login" ? 1 : 12}
                  maxLength={72}
                />
                {mode !== "login" && (
                  <p className="text-xs text-muted-foreground">
                    Use 12–72 bytes.
                  </p>
                )}
              </div>
            )}
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            )}
            {notice && (
              <p role="status" className="text-sm text-primary">
                {notice}
              </p>
            )}
            <Button type="submit" disabled={busy} className="w-full">
              {busy
                ? "Please wait…"
                : mode === "signup"
                  ? "Create account"
                  : mode === "reset"
                    ? "Send reset link"
                    : mode === "confirm"
                      ? "Update password"
                      : "Sign in"}
              <ChevronRight size={16} />
            </Button>
          </form>
          <div className="mt-5 flex flex-col gap-2 items-center">
            <Button
              variant="link"
              onClick={() => {
                setError("");
                setNotice("");
                setMode(mode === "signup" ? "login" : "signup");
              }}
            >
              {mode === "signup"
                ? "Already have an account? Sign in"
                : "New to Relay? Create an account"}
            </Button>
            {mode === "login" && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setMode("reset")}
              >
                Forgot password?
              </Button>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
function CreateWorkspace({
  create,
  run,
  busy,
}: {
  create: (n: string) => Promise<void>;
  run: Run;
  busy: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="New workspace">
          <Plus size={16} />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create workspace</DialogTitle>
          <DialogDescription>
            A separate inbox and team for each business.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const name = String(new FormData(e.currentTarget).get("name"));
            run(async () => {
              await create(name);
              setOpen(false);
            });
          }}
        >
          <Input
            name="name"
            aria-label="Workspace name"
            placeholder="Business name"
            required
            maxLength={120}
          />
          <Button disabled={busy}>Create workspace</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
function FakeMessage({
  base,
  run,
  busy,
}: {
  base: string;
  run: Run;
  busy: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Plus size={15} />
          <span className="hidden sm:inline">Simulate message</span>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>A message from your customer</DialogTitle>
          <DialogDescription>
            Try the complete inbox journey with simulated WhatsApp.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            run(async () => {
              await api(`${base}/fake/inbound`, "POST", {
                id: crypto.randomUUID(),
                name: d.get("name"),
                phone: d.get("phone"),
                body: d.get("body"),
              });
              setOpen(false);
            });
          }}
        >
          <label className="block space-y-2">
            Customer name
            <Input
              name="name"
              defaultValue="Aarav Sharma"
              required
              maxLength={120}
            />
          </label>
          <label className="block space-y-2">
            Phone number
            <Input
              name="phone"
              defaultValue="919876543210"
              pattern="[0-9]+"
              required
              maxLength={40}
            />
          </label>
          <label className="block space-y-2">
            Message
            <Textarea
              name="body"
              aria-label="Message"
              defaultValue="Hi! I’d like to know more about your services."
              required
              maxLength={4096}
            />
          </label>
          <Button disabled={busy}>Receive message</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function WorkspaceSettings({
  workspace,
  connection,
  members,
  base,
  run,
  busy,
  refresh,
  userId,
}: {
  userId: string;
  workspace: Workspace;
  connection: Connection | null;
  members: Member[];
  base: string;
  run: Run;
  busy: boolean;
  refresh: () => Promise<void>;
}) {
  const [notice, setNotice] = useState("");
  const admin = workspace.role !== "agent";
  return (
    <div className="grid xl:grid-cols-2 gap-6 max-w-6xl">
      <Card>
        <CardHeader>
          <div className="flex gap-3 items-center">
            <Building2 size={19} className="text-primary" />
            <CardTitle>1. Your business</CardTitle>
            {workspace.profile.business && (
              <Check size={16} className="ml-auto text-primary" />
            )}
          </div>
          <CardDescription>
            A few details to make this space your own.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              run(async () => {
                await api(base, "PATCH", {
                  business: d.get("business"),
                  timezone: d.get("timezone"),
                  team_done: workspace.profile.team_done || false,
                });
                await refresh();
                setNotice("Business profile saved");
              });
            }}
          >
            <label className="block space-y-2">
              Business profile
              <Textarea
                name="business"
                defaultValue={workspace.profile.business}
                placeholder="Tell your team what your business does"
                maxLength={300}
                disabled={!admin}
              />
            </label>
            <label className="block space-y-2">
              Business timezone
              <Input
                name="timezone"
                defaultValue={workspace.profile.timezone || "Asia/Kolkata"}
                disabled={!admin}
                required
              />
            </label>
            <p className="text-xs text-muted-foreground">
              Business-hours automation uses Monday–Friday, 9am–5pm in this
              timezone.
            </p>
            <Button disabled={busy || !admin}>Save business profile</Button>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <div className="flex gap-3 items-center">
            <Users size={19} className="text-primary" />
            <CardTitle>2. Bring your team</CardTitle>
          </div>
          <CardDescription>
            Invite an admin or agent to share the inbox.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-3">
            {members.map((m) => (
              <div key={m.id} className="flex items-center gap-3 text-sm">
                <span className="h-8 w-8 rounded-full bg-muted grid place-items-center text-xs font-semibold">
                  {m.email.slice(0, 2).toUpperCase()}
                </span>
                <span className="flex-1 truncate">{m.email}</span>
                <Badge variant="outline">{m.role}</Badge>
                <span
                  className={`h-2 w-2 rounded-full ${m.available ? "bg-green-500" : "bg-slate-300"}`}
                />
              </div>
            ))}
          </div>
          {admin && (
            <form
              className="space-y-3 border-t pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                const f = e.currentTarget,
                  d = new FormData(f);
                run(async () => {
                  await api(`${base}/invitations`, "POST", {
                    email: d.get("email"),
                    role: d.get("role"),
                  });
                  f.reset();
                  setNotice(
                    "Invitation sent. Open local emails at localhost:8025.",
                  );
                });
              }}
            >
              <Input
                name="email"
                type="email"
                aria-label="Teammate email"
                placeholder="teammate@business.com"
                required
              />
              <div className="flex gap-3">
                <select name="role" aria-label="Invitation role">
                  <option value="agent">Agent</option>
                  <option value="admin">Admin</option>
                </select>
                <Button disabled={busy}>Send invitation</Button>
              </div>
            </form>
          )}
          <Button
            variant="outline"
            onClick={() =>
              run(async () => {
                await api(`${base}/availability`, "PATCH", {
                  available: !members.find((m) => m.id === userId)?.available,
                });
                await refresh();
              })
            }
          >
            {" "}
            {members.find((m) => m.id === userId)?.available
              ? "Set yourself away"
              : "Set yourself available"}
          </Button>
        </CardContent>
      </Card>
      <Card className="xl:col-span-2">
        <CardHeader>
          <div className="flex gap-3 items-center">
            <MessageCircle size={19} className="text-primary" />
            <CardTitle>3. Connect WhatsApp</CardTitle>
            <Badge className="ml-auto" variant="secondary">
              {connection?.status || "Loading…"}
            </Badge>
          </div>
          <CardDescription>
            {connection?.local
              ? "Use simulated WhatsApp to try the product without credentials."
              : "Connect your Meta test phone with your official Cloud API credentials."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {connection?.status === "connected" ? (
            <div className="flex gap-4 items-center justify-between rounded-xl border bg-muted/50 p-5">
              <div>
                <p className="font-medium">
                  {connection.mode === "fake"
                    ? "Your simulated number is ready"
                    : "Meta WhatsApp connected"}
                </p>
                <p className="text-sm text-muted-foreground mt-1">
                  {connection.mode === "fake"
                    ? "Use “Simulate message” to start a customer conversation."
                    : connection.phone_id}
                </p>
              </div>
              <Button
                disabled={busy || !admin}
                variant="outline"
                onClick={() =>
                  run(async () => {
                    await api(`${base}/connection`, "DELETE");
                    await refresh();
                  })
                }
              >
                Disconnect
              </Button>
            </div>
          ) : connection?.local ? (
            <Button
              disabled={busy || !admin}
              onClick={() =>
                run(async () => {
                  await api(`${base}/connection`, "PUT", { mode: "fake" });
                  await refresh();
                  setNotice(
                    "WhatsApp simulator connected. Open the inbox to get started.",
                  );
                })
              }
            >
              <Radio size={16} />
              Connect simulated WhatsApp
            </Button>
          ) : (
            connection && (
              <form
                className="grid md:grid-cols-2 gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  const d = new FormData(e.currentTarget);
                  run(async () => {
                    await api(`${base}/connection`, "PUT", {
                      mode: "live",
                      phone_id: d.get("phone"),
                      waba_id: d.get("waba"),
                      token: d.get("token"),
                    });
                    await refresh();
                  });
                }}
              >
                <label className="space-y-2">
                  Phone number ID
                  <Input name="phone" required disabled={!admin} />
                </label>
                <label className="space-y-2">
                  WhatsApp business account ID
                  <Input name="waba" required disabled={!admin} />
                </label>
                <label className="space-y-2 md:col-span-2">
                  System user access token
                  <Input
                    name="token"
                    type="password"
                    required
                    disabled={!admin}
                    autoComplete="off"
                  />
                </label>
                <div>
                  <Button disabled={busy || !admin}>
                    Verify and connect Meta
                  </Button>
                </div>
              </form>
            )
          )}
          <p className="text-xs text-muted-foreground">
            Your business owns its Meta account. Live Meta usage charges are
            billed separately by Meta.
          </p>
        </CardContent>
      </Card>
      {notice && (
        <p role="status" className="text-sm text-primary xl:col-span-2">
          {notice}
        </p>
      )}
      {!admin && (
        <p className="text-sm text-muted-foreground">
          An owner or admin can update workspace settings.
        </p>
      )}
    </div>
  );
}
