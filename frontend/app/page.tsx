"use client";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
} from "react";
import { flushSync } from "react-dom";
import {
  Workflow,
  Plus,
  Radio,
  Users,
  Building2,
  TriangleAlert,
  ChevronRight,
  Check,
  Megaphone,
  ContactRound,
} from "lucide-react";
import { Select, SelectItem } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { WhatsAppIcon } from "@/components/ui/whatsapp-icon";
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
  type MetaSetup,
  type InvitationPreview,
  type InboxCounts,
} from "@/lib/api";
import { endSession, sessionSignal } from "@/lib/session";
import { stopBackLayers } from "@/components/use-back-layer";
import { UserManagement } from "@/components/user-management";
import { BusinessProfile } from "@/components/business-profile";
import { SettingsRow } from "@/components/settings-row";
import { StatusPill } from "@/components/status-pill";
import { TeamMembers } from "@/components/team-members";
import {
  Onboarding,
  OnboardingThread,
  SetupBanner,
} from "@/components/onboarding";
import { Inbox } from "@/components/inbox";
import { useDrafts } from "@/components/use-drafts";
import { useScreen, useTouchSizes } from "@/components/use-screen";
import { AgentPerformance } from "@/components/agent-performance";
import { WorkspaceHeader } from "@/components/workspace-header";
import { WorkspaceSidebar } from "@/components/workspace-sidebar";
import { MobileNavigation } from "@/components/mobile-navigation";
import { MetaPreparation } from "@/components/meta-preparation";
import { EmbeddedSignup } from "@/components/embedded-signup";
import { InboxDialogContent } from "@/components/inbox-dialog";
import { AutomationsPage } from "@/components/automations-page";
import { Auth, notifySessionChange } from "@/components/auth";

type Run = (fn: () => Promise<void>) => Promise<void>;

/** Takes a used invitation link out of history, keeping each entry's Back depth. */
function forgetInvite(token: string) {
  const clean = () => {
    if (new URLSearchParams(location.search).get("invite") !== token) return;
    const depth = history.state?.relayDepth;
    history.replaceState(depth ? { relayDepth: depth } : null, "", "/");
  };
  clean();
  // The entry under an open chat can only be changed once it is reached.
  window.addEventListener("popstate", clean);
}

/**
 * Tabs share the session cookie. After another tab signs in or out, this one
 * drops everything it holds for the old account at once and reloads.
 */
export default function Home() {
  const [reloading, setReloading] = useState(false);
  useEffect(() => {
    const reload = () => location.reload();
    const channel = new BroadcastChannel("relay-session");
    channel.onmessage = () => {
      // One reload is enough, however many messages follow.
      channel.onmessage = null;
      endSession();
      stopBackLayers();
      flushSync(() => setReloading(true));
      // The browser sometimes drops a reload that starts while a history step
      // is finishing, so each one gets a single later try.
      const reloadWithRetry = () => {
        reload();
        setTimeout(reload, 2000);
      };
      // The person's own Back cancels a reload, so start it again.
      window.addEventListener("popstate", reloadWithRetry);
      // Back or Forward can also bring this page back as it was.
      window.addEventListener("pageshow", (event) => {
        if (event.persisted) reloadWithRetry();
      });
      reloadWithRetry();
    };
    const notifyPeers = () => channel.postMessage("changed");
    window.addEventListener("relay-session-change", notifyPeers);
    return () => {
      window.removeEventListener("relay-session-change", notifyPeers);
      channel.close();
    };
  }, []);
  if (!reloading) return <Relay />;
  return (
    <main className="grid min-h-screen place-content-center justify-items-center gap-4 text-sm text-muted-foreground">
      <p role="status">Reloading…</p>
      <Button variant="outline" onClick={() => location.reload()}>
        Reload
      </Button>
    </main>
  );
}

function Relay() {
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true),
    [workspaces, setWorkspaces] = useState<Workspace[]>([]),
    [wid, setWid] = useState(""),
    [view, setView] = useState("inbox"),
    [onboardingConversation, setOnboardingConversation] = useState(""),
    // The chat that setup opens, until the person goes to another page.
    [openingConversation, setOpeningConversation] = useState(""),
    [chatOpen, setChatOpen] = useState(false),
    [error, setError] = useState(""),
    [running, setRunning] = useState(0),
    [revision, setRevision] = useState(0),
    [live, setLive] = useState(false),
    [connection, setConnection] = useState<Connection | null>(null),
    [members, setMembers] = useState<Member[]>([]),
    [badge, setBadge] = useState(0),
    [invite, setInvite] = useState("");
  const [invitation, setInvitation] = useState<InvitationPreview | null>(null);
  const [invitationError, setInvitationError] = useState("");
  useEffect(() => {
    if (!invite) {
      setInvitation(null);
      return;
    }
    let current = true;
    api<InvitationPreview>("/invitations/preview", "POST", { token: invite })
      .then((value) => {
        if (current) {
          setInvitation(value);
          setInvitationError("");
        }
      })
      .catch((e) => {
        if (current) setInvitationError(e.message);
      });
    return () => {
      current = false;
    };
  }, [invite]);
  const workspaceScope = useRef(wid);
  workspaceScope.current = wid;
  const workspace = workspaces.find((w) => w.id === wid);
  const base = `/workspaces/${wid}`;
  // Held here so drafts survive visits to other pages.
  const draftStore = useDrafts(base);
  const screen = useScreen();
  const touch = useTouchSizes();
  // Actions can overlap, and the first to end must not free the others.
  const busy = running > 0;
  const run: Run = async (fn) => {
    setError("");
    setRunning((n) => n + 1);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operation failed");
    } finally {
      setRunning((n) => n - 1);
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
    setInvite(new URLSearchParams(location.search).get("invite") || "");
    const verifying = new URLSearchParams(location.search).has("verify");
    api<User>("/auth/session")
      .then((signedIn) => {
        setUser(signedIn);
        // A verification link for another account must not look like it worked.
        if (verifying)
          setError("Sign out to finish creating the other account.");
      })
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (user) loadWorkspaces().catch((e) => setError(e.message));
  }, [user, loadWorkspaces]);
  const refresh = useCallback(async () => {
    if (!wid) return;
    const [c, m, counts] = await Promise.all([
      api<Connection>(`${base}/connection`),
      api<Member[]>(`${base}/members`),
      api<InboxCounts>(`${base}/conversations/counts`),
    ]);
    if (workspaceScope.current !== wid) return;
    setConnection(c);
    setMembers(m);
    setBadge(counts.badge);
  }, [wid, base]);
  useEffect(() => {
    setConnection(null);
    setMembers([]);
    setBadge(0);
    setOnboardingConversation("");
    setOpeningConversation("");
    if (wid) {
      localStorage.setItem("workspace", wid);
      refresh().catch((e) => setError(e.message));
      const es = new EventSource(`/api/v1${base}/events`);
      es.onopen = () => setLive(true);
      es.onmessage = () => setRevision((n) => n + 1);
      es.onerror = () => {
        setLive(false);
        loadWorkspaces().catch((e) => setError(e.message));
      };
      return () => {
        es.close();
        setLive(false);
      };
    }
  }, [wid, base, refresh, loadWorkspaces]);
  useEffect(() => {
    if (wid && revision > 0)
      Promise.all([refresh(), loadWorkspaces()]).catch((e) =>
        setError(e.message),
      );
  }, [wid, revision, refresh, loadWorkspaces]);
  const create = async (name: string) => {
    const w = await api<{ id: string }>("/workspaces", "POST", { name });
    await loadWorkspaces();
    setWid(w.id);
    setView("setup");
  };
  const [settingsSection, setSettingsSection] =
    useState<SettingsSection>("business");
  useLayoutEffect(() => {
    // Braces matter: newer browsers return a promise here, not a clean-up.
    window.scrollTo(0, 0);
  }, [view]);
  const navigate = (nextView: string) => {
    if (nextView === "settings") setSettingsSection("business");
    setOpeningConversation("");
    setView(nextView);
  };
  if (loading)
    return (
      <main className="grid min-h-screen place-items-center text-sm text-muted-foreground">
        Opening your workspace…
      </main>
    );
  if (!user)
    return (
      <Auth
        onAuth={setUser}
        invitation={invitation}
        invitationError={invitationError}
      />
    );
  const navigation = {
    view,
    navigate,
    canManageWorkspace: !!workspace && workspace.role !== "agent",
    unread: badge,
  };
  return (
    <div
      data-screen={screen}
      data-touch={touch || undefined}
      className={`workspace-shell ${view === "inbox" && workspace ? "inbox-active" : ""} ${chatOpen ? "chat-open" : ""}`}
    >
      <WorkspaceHeader
        user={user}
        role={workspace?.role}
        live={live}
        busy={busy}
        member={members.find((m) => m.id === user.id)}
        timezone={workspace?.profile.timezone}
        onAccountOpen={() => void refresh().catch((e) => setError(e.message))}
        onAvailability={(change) =>
          run(async () => {
            await api(`${base}/availability`, "PATCH", change);
            await refresh();
          })
        }
        onSignOut={() =>
          run(async () => {
            await api("/auth/logout", "POST", {});
            notifySessionChange();
            setUser(null);
            setWorkspaces([]);
            setWid("");
          })
        }
      />
      {screen !== "phone" && <WorkspaceSidebar {...navigation} />}
      <main className="min-w-0">
        <div
          className={`workspace-content ${view === "inbox" && workspace ? "inbox-page" : ""}`}
        >
          {((view !== "inbox" &&
            view !== "reports" &&
            view !== "setup" &&
            !(
              (view === "quick-replies" || view === "templates") &&
              workspace?.role !== "agent"
            )) ||
            !workspace) && (
            <div className="page-heading flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 className="page-title">
                  {view === "inbox"
                    ? "Team Inbox"
                    : view === "campaigns"
                      ? "Campaigns"
                      : view === "contacts"
                        ? "Contacts"
                        : view === "automation"
                          ? "Automations"
                          : view === "users"
                            ? "User Management"
                            : view === "quick-replies"
                              ? "Quick replies"
                              : view === "templates"
                                ? "WhatsApp templates"
                                : "Settings"}
                </h1>
                {view !== "templates" && view !== "quick-replies" && (
                  <p className="mt-2 text-base text-muted-foreground">
                    {view === "inbox"
                      ? "Every conversation. One connected team."
                      : view === "campaigns"
                        ? "Reach your customers with messages that matter."
                        : view === "contacts"
                          ? "A home for your customer relationships."
                          : view === "automation"
                            ? "Automated replies and workflow tools are planned for a future release."
                            : view === "settings" && workspace
                              ? `${workspace.name} workspace`
                              : "Set up your business, invite teammates and connect WhatsApp."}
                  </p>
                )}
              </div>
              {(view === "settings" || view === "users") && (
                <div className="workspace-controls flex items-center gap-2 min-w-0">
                  <Select
                    aria-label="Switch workspace"
                    value={wid}
                    onValueChange={(value) => {
                      setWid(value);
                      // Stay on the same screen. User management is not
                      // open to agents, so they land on Settings instead.
                      const role = workspaces.find((w) => w.id === value)?.role;
                      if (view === "users" && role === "agent")
                        setView("settings");
                    }}
                    className="workspace-select"
                  >
                    {!workspaces.length && (
                      <SelectItem value="">No workspace</SelectItem>
                    )}
                    {workspaces.map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.name}
                      </SelectItem>
                    ))}
                  </Select>
                  <CreateWorkspace create={create} run={run} busy={busy} />
                </div>
              )}
            </div>
          )}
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
                  {invitationError ||
                    (invitation
                      ? `Join ${invitation.workspace} as ${invitation.email}.`
                      : "Loading invitation...")}
                </p>
                <Button
                  disabled={
                    busy || !invitation || user.email !== invitation.email
                  }
                  onClick={() =>
                    run(async () => {
                      const joined = await api<{ id: string }>(
                        "/invitations/accept",
                        "POST",
                        {
                          token: invite,
                        },
                      );
                      setInvite("");
                      forgetInvite(invite);
                      await loadWorkspaces();
                      setWid(joined.id);
                      setView("inbox");
                    })
                  }
                >
                  Accept invitation
                </Button>
              </CardContent>
            </Card>
          )}
          {!workspace && invite ? (
            <p className="text-sm text-muted-foreground">
              {invitation && user.email !== invitation.email
                ? `Sign out and use ${invitation.email} to accept this invitation.`
                : invitationError
                  ? "Ask your administrator to resend the invitation."
                  : "Accept your invitation to open the team inbox."}
            </p>
          ) : !workspace ? (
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
                    autoComplete="organization"
                    required
                    maxLength={120}
                  />
                  <Button disabled={busy} type="submit">
                    Create workspace <ChevronRight size={16} />
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : view === "setup" && workspace.role !== "agent" ? (
            <Onboarding
              key={wid}
              base={base}
              workspace={workspace}
              revision={revision}
              refreshWorkspace={async () => {
                await refresh();
                await loadWorkspaces();
              }}
              onSettings={() => navigate("settings")}
              onTeam={() => navigate("users")}
              onInbox={() => {
                setOnboardingConversation("");
                navigate("inbox");
              }}
              simulator={
                <FakeMessage base={base} run={run} busy={busy} guided />
              }
              onConversation={(id) => {
                setOnboardingConversation(id);
                navigate("inbox");
                setOpeningConversation(id);
              }}
            />
          ) : view === "reports" && workspace.role !== "agent" ? (
            <AgentPerformance key={wid} base={base} />
          ) : view === "users" ? (
            <UserManagement
              key={wid}
              base={base}
              workspace={workspace}
              userId={user.id}
              revision={revision}
              onChanged={async () => {
                await refresh();
                await loadWorkspaces();
              }}
            />
          ) : (view === "quick-replies" || view === "templates") &&
            workspace.role !== "agent" ? (
            <AutomationsPage
              key={wid}
              view={view}
              base={base}
              onNavigate={navigate}
            />
          ) : view === "settings" ? (
            <WorkspaceSettings
              key={wid}
              onGuidedSetup={() => navigate("setup")}
              section={settingsSection}
              setSection={setSettingsSection}
              onUsers={() => setView("users")}
              revision={revision}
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
          ) : view === "campaigns" || view === "contacts" ? (
            <UpcomingSection section={view} onInbox={() => setView("inbox")} />
          ) : view === "automation" ||
            view === "quick-replies" ||
            view === "templates" ? (
            <UpcomingSection
              section="automation"
              onInbox={() => setView("inbox")}
            />
          ) : connection && connection.status !== "connected" ? (
            <section
              aria-label="WhatsApp connection"
              className="m-auto max-w-lg px-4 py-16 text-center"
            >
              <h1 className="sr-only">Team Inbox</h1>
              <div className="mx-auto mb-4 grid size-14 place-items-center rounded-full bg-red-100 text-red-700">
                <TriangleAlert aria-hidden="true" className="size-6" />
              </div>
              <h2 className="text-xl font-semibold">
                Connect WhatsApp to start receiving messages
              </h2>
              <p className="mt-2 text-muted-foreground">
                Your inbox is paused until a number is connected.
                {workspace.role === "agent" &&
                  " Ask an owner or admin to reconnect."}
              </p>
              {workspace.role !== "agent" && (
                <Button
                  className="mt-5 bg-foreground hover:bg-foreground/90"
                  onClick={() => {
                    navigate("settings");
                    setSettingsSection("whatsapp");
                  }}
                >
                  Reconnect WhatsApp
                </Button>
              )}
            </section>
          ) : (
            <>
              <Inbox
                key={`${wid}:${onboardingConversation}`}
                initialConversation={openingConversation}
                firstConversation={onboardingConversation}
                firstConversationBanner={
                  onboardingConversation && workspace.role !== "agent" ? (
                    <OnboardingThread
                      key={base}
                      base={base}
                      conversation={onboardingConversation}
                      revision={revision}
                      onTeam={() => navigate("users")}
                    />
                  ) : undefined
                }
                canManageReplies={workspace.role !== "agent"}
                role={workspace.role}
                base={base}
                draftStore={draftStore}
                user={user}
                members={members}
                toolbarAction={
                  workspace.role !== "agent" &&
                  connection?.mode === "fake" &&
                  connection.status === "connected" ? (
                    <FakeMessage base={base} run={run} busy={busy} />
                  ) : undefined
                }
                revision={revision}
                connected={connection?.status === "connected"}
                run={run}
                busy={busy}
                onChatOpenChange={setChatOpen}
              />
            </>
          )}
        </div>
      </main>
      {screen === "phone" && <MobileNavigation {...navigation} />}
    </div>
  );
}

function UpcomingSection({
  section,
  onInbox,
}: {
  section: "campaigns" | "contacts" | "automation";
  onInbox: () => void;
}) {
  const campaigns = section === "campaigns";
  const contacts = section === "contacts";
  const Icon = campaigns ? Megaphone : contacts ? ContactRound : Workflow;
  return (
    <section
      className="upcoming-section"
      aria-label={`${campaigns ? "Campaigns" : contacts ? "Contacts" : "Automations"} availability`}
    >
      <div className="upcoming-icon">
        <Icon size={32} strokeWidth={1.5} />
      </div>
      <Badge variant="secondary">Coming soon</Badge>
      <h2>
        {campaigns
          ? "Make every message count"
          : contacts
            ? "Get to know your customers"
            : "Automations are coming soon"}
      </h2>
      <p>
        {campaigns
          ? "Campaign creation, audiences and broadcast messaging are planned for a future release."
          : contacts
            ? "A dedicated contact directory, customer segments and consent management are planned for a future release. You can view individual customer details in Team Inbox today."
            : "Workflow building, starter templates and automated replies are planned for a future release."}
      </p>
      <Button onClick={onInbox}>
        Go to Team Inbox <ChevronRight size={16} />
      </Button>
    </section>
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
      <DialogTrigger
        render={
          <Button
            aria-label="New workspace"
            className="max-md:size-11 max-md:p-0"
          >
            <Plus size={16} />
            <span className="max-md:hidden">New workspace</span>
          </Button>
        }
      />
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
            autoComplete="organization"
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
  guided = false,
}: {
  base: string;
  run: Run;
  busy: boolean;
  guided?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        setError("");
      }}
    >
      <Tooltip content="Simulate message" side="bottom" disabled={open}>
        <DialogTrigger
          render={
            <Button
              variant={guided ? "default" : "outline"}
              size={guided ? "default" : "icon-sm"}
              aria-label="Simulate message"
            >
              <Plus size={15} />
              {guided && "Simulate message"}
            </Button>
          }
        />
      </Tooltip>
      <InboxDialogContent>
        <DialogHeader>
          <DialogTitle>A message from your customer</DialogTitle>
          <DialogDescription>
            Try the complete inbox journey with simulated WhatsApp.
          </DialogDescription>
        </DialogHeader>
        <form
          className="inbox-dialog-form"
          onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            setError("");
            run(async () => {
              try {
                let mediaID = "";
                const file = d.get("attachment");
                if (file instanceof File && file.size > 0) {
                  const uploaded = await fetch(`/api/v1${base}/media`, {
                    method: "POST",
                    headers: { "Content-Type": file.type, "X-CSRF": "1" },
                    body: file,
                    signal: sessionSignal,
                  });
                  if (!uploaded.ok)
                    throw new Error((await uploaded.json()).detail);
                  mediaID = (await uploaded.json()).id;
                }
                await api(`${base}/fake/inbound`, "POST", {
                  id: crypto.randomUUID(),
                  name: d.get("name"),
                  phone: d.get("phone"),
                  body: d.get("body"),
                  media_id: mediaID,
                });
                setOpen(false);
              } catch (e) {
                setError(
                  e instanceof Error
                    ? e.message
                    : "Could not receive the simulated message. Try again.",
                );
              }
            });
          }}
        >
          <div className="inbox-dialog-body space-y-4">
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
            <label className="block space-y-2">
              Customer attachment (optional)
              <Input
                name="attachment"
                type="file"
                accept="image/png,image/jpeg,application/pdf"
                disabled={busy}
              />
              <span className="text-xs text-muted-foreground">
                PNG, JPEG or PDF, up to 5 MiB.
              </span>
            </label>
          </div>
          {error && (
            <p role="alert" className="text-sm text-red-800">
              {error}
            </p>
          )}
          <Button disabled={busy}>
            {busy ? "Receiving…" : "Receive message"}
          </Button>
        </form>
      </InboxDialogContent>
    </Dialog>
  );
}

const settingsSections = [
  ["business", "Business"],
  ["team", "Team"],
  ["whatsapp", "WhatsApp"],
] as const;
type SettingsSection = (typeof settingsSections)[number][0];

function WorkspaceSettings({
  section,
  setSection,
  onGuidedSetup,
  onUsers,
  revision,
  workspace,
  connection,
  members,
  base,
  run,
  busy,
  refresh,
  userId,
}: {
  section: SettingsSection;
  setSection: (section: SettingsSection) => void;
  onGuidedSetup: () => void;
  onUsers: () => void;
  revision: number;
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
  const sectionDone: Record<SettingsSection, boolean> = {
    business: !!workspace.profile.business,
    team: members.length > 0,
    whatsapp: connection?.status === "connected",
  };
  const [setup, setSetup] = useState<MetaSetup | null>(null),
    [setupError, setSetupError] = useState("");
  useEffect(() => {
    if (!admin) return;
    let current = true;
    api<MetaSetup>(`${base}/connection/setup`)
      .then((value) => {
        if (current) setSetup(value);
      })
      .catch((e) => {
        if (current) setSetupError(e.message);
      });
    return () => {
      current = false;
    };
  }, [base, admin]);
  return (
    <div className="workspace-settings space-y-4">
      {admin && (
        <SetupBanner
          base={base}
          revision={revision}
          onContinue={onGuidedSetup}
        />
      )}
      <div className="flex flex-col gap-6 md:flex-row">
        <div className="shrink-0 md:w-44">
          <nav
            aria-label="Settings sections"
            className="flex flex-wrap gap-1 md:flex-col"
          >
            {settingsSections.map(([id, label]) => (
              <Button
                key={id}
                variant={section === id ? "secondary" : "ghost"}
                className="justify-start"
                aria-current={section === id ? "page" : undefined}
                onClick={() => setSection(id)}
              >
                {label}
                {sectionDone[id] && (
                  <Check
                    aria-hidden="true"
                    className="ml-auto text-green-600"
                    strokeWidth={3}
                  />
                )}
              </Button>
            ))}
          </nav>
        </div>
        {/* Sections stay mounted so unsaved input survives switching. */}
        <div className="min-w-0 flex-1 space-y-4">
          <div hidden={section !== "business"}>
            <BusinessProfile
              workspace={workspace}
              base={base}
              refresh={refresh}
            />
          </div>
          <div hidden={section !== "team"}>
            <Card>
              <CardHeader>
                <div className="flex gap-3 items-center">
                  <span className="settings-icon">
                    <Users size={19} />
                  </span>
                  <CardTitle>Team</CardTitle>
                  <StatusPill done={members.length > 0}>
                    {members.length === 1
                      ? "1 member"
                      : `${members.length} members`}
                  </StatusPill>
                </div>
                <CardDescription>
                  Invite an admin or agent to share the inbox.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <SettingsRow
                  title="Members"
                  hint="Everyone who can use this inbox."
                >
                  <TeamMembers base={base} members={members} userId={userId} />
                </SettingsRow>
                {admin && (
                  <SettingsRow
                    title="Manage"
                    hint="Invite people and change roles."
                  >
                    <Button onClick={onUsers}>
                      <Users size={16} />
                      User Management
                    </Button>
                  </SettingsRow>
                )}
              </CardContent>
            </Card>
          </div>
          <div hidden={section !== "whatsapp"}>
            <Card>
              <CardHeader>
                <div className="flex gap-3 items-center">
                  <span className="settings-icon">
                    <WhatsAppIcon size={19} />
                  </span>
                  <CardTitle>WhatsApp</CardTitle>
                  <StatusPill done={connection?.status === "connected"}>
                    {!connection
                      ? "Loading…"
                      : connection.status === "connected"
                        ? "Connected"
                        : "Not connected"}
                  </StatusPill>
                </div>
                <CardDescription>
                  {connection?.local
                    ? "Use simulated WhatsApp to try the product without credentials."
                    : "Connect a WhatsApp number through Meta or use advanced manual setup."}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <SettingsRow
                  title="Connection"
                  hint="The number this workspace uses."
                >
                  <div className="space-y-4">
                    {connection?.status === "connected" ? (
                      <div className="flex flex-wrap gap-4 items-center justify-between rounded-xl border bg-muted/50 p-5">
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
                          {connection.account_type === "coexistence" && (
                            <div className="mt-2 space-y-1 text-sm text-muted-foreground">
                              <p>
                                You can keep replying in the WhatsApp Business
                                app.
                              </p>
                              {connection.history_sync === "pending" && (
                                <p>
                                  Keep the app open while Meta checks or syncs
                                  your chat history.
                                </p>
                              )}
                              {connection.history_sync === "complete" && (
                                <p>Chat history sync completed.</p>
                              )}
                              {connection.history_sync === "declined" && (
                                <p>
                                  You chose to keep your chat history in
                                  WhatsApp.
                                </p>
                              )}
                              {connection.history_sync === "failed" && (
                                <p>
                                  Meta did not confirm history sync. You can
                                  still use the connected number for new
                                  messages.
                                </p>
                              )}
                              <p>
                                To remove Meta access, open WhatsApp Business →
                                Settings → Account → Business Platform →
                                Disconnect Account.
                              </p>
                            </div>
                          )}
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
                            await api(`${base}/connection`, "PUT", {
                              mode: "fake",
                            });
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
                      connection &&
                      (admin && !setup?.ready ? (
                        <p className="rounded-lg border bg-muted p-4 text-sm">
                          {setupError
                            ? "Service configuration could not be checked."
                            : setup
                              ? "Live connection isn’t ready yet. Review the setup checklist below before entering credentials."
                              : "Checking live connection setup…"}
                        </p>
                      ) : (
                        <details className="rounded-lg border p-4">
                          <summary className="cursor-pointer text-sm font-medium">
                            Advanced manual connection
                          </summary>
                          <form
                            className="mt-4 grid md:grid-cols-2 gap-4"
                            onSubmit={(e) => {
                              e.preventDefault();
                              const form = e.currentTarget,
                                d = new FormData(form);
                              run(async () => {
                                await api(`${base}/connection`, "PUT", {
                                  mode: "live",
                                  phone_id: d.get("phone"),
                                  waba_id: d.get("waba"),
                                  token: d.get("token"),
                                });
                                await refresh();
                                form.reset();
                              });
                            }}
                          >
                            <label className="space-y-2">
                              Phone number ID
                              <Input
                                name="phone"
                                required
                                disabled={!admin}
                                inputMode="numeric"
                                pattern="[0-9]{1,40}"
                                maxLength={40}
                              />
                            </label>
                            <label className="space-y-2">
                              WhatsApp business account ID
                              <Input
                                name="waba"
                                required
                                disabled={!admin}
                                inputMode="numeric"
                                pattern="[0-9]{1,40}"
                                maxLength={40}
                              />
                            </label>
                            <label className="space-y-2 md:col-span-2">
                              System user access token
                              <Input
                                name="token"
                                type="password"
                                required
                                disabled={!admin}
                                autoComplete="off"
                                minLength={20}
                                maxLength={4096}
                              />
                            </label>
                            <div>
                              <Button disabled={busy || !admin}>
                                Verify and connect Meta
                              </Button>
                            </div>
                          </form>
                        </details>
                      ))
                    )}
                    {admin && connection && !connection.local && (
                      <EmbeddedSignup
                        key={`${base}:${connection.status}`}
                        base={base}
                        replacing={connection.status === "connected"}
                        onConnected={refresh}
                      />
                    )}
                  </div>
                </SettingsRow>
                {admin && connection && (
                  <SettingsRow
                    title={connection.local ? "Real number" : "Setup checklist"}
                    hint={
                      connection.local
                        ? "Move on from the simulator."
                        : "What a live connection needs."
                    }
                  >
                    <MetaPreparation
                      setup={setup}
                      error={setupError}
                      local={connection.local}
                    />
                  </SettingsRow>
                )}
                <SettingsRow title="Billing" hint="Who pays Meta.">
                  <p className="text-sm text-muted-foreground">
                    Your business owns its Meta account. Live Meta usage charges
                    are billed separately by Meta.
                  </p>
                </SettingsRow>
              </CardContent>
            </Card>
          </div>
          {notice && (
            <p role="status" className="text-sm text-primary">
              {notice}
            </p>
          )}
          {!admin && (
            <p className="text-sm text-muted-foreground">
              An owner or admin can update workspace settings.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
