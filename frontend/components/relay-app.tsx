"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { flushSync } from "react-dom";
import { Building2, ChevronRight } from "lucide-react";
import { Auth, notifySessionChange } from "@/components/auth";
import { CreateWorkspace } from "@/components/create-workspace";
import { AppSkeleton } from "@/components/loading";
import { MobileNavigation } from "@/components/mobile-navigation";
import { PaymentAlert } from "@/components/payment-alert";
import {
  RelayContext,
  type RelayValue,
  type Run,
} from "@/components/relay-context";
import { ScreenLink, useNavigate } from "@/components/screen-link";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectItem } from "@/components/ui/select";
import { stopBackLayers, useLanding } from "@/components/use-back-layer";
import { useDrafts } from "@/components/use-drafts";
import { useScreen, useTouchSizes } from "@/components/use-screen";
import { WorkspaceHeader } from "@/components/workspace-header";
import { WorkspaceSidebar } from "@/components/workspace-sidebar";
import {
  api,
  type User,
  type Workspace,
  type Connection,
  type Member,
  type InvitationPreview,
  type InboxCounts,
} from "@/lib/api";
import {
  managerScreens,
  readPath,
  screenPath,
  type Screen,
} from "@/lib/screens";
import { endSession } from "@/lib/session";

/** Takes a used invitation link out of history, keeping each entry's Back depth. */
function forgetInvite(token: string) {
  const clean = () => {
    if (new URLSearchParams(location.search).get("invite") !== token) return;
    const depth = history.state?.relayDepth;
    history.replaceState(
      depth ? { relayDepth: depth } : null,
      "",
      location.pathname,
    );
  };
  clean();
  // The entry under an open chat can only be changed once it is reached.
  window.addEventListener("popstate", clean);
}

/**
 * Tabs share the session cookie. After another tab signs in or out, this one
 * drops everything it holds for the old account at once and reloads.
 */
export function RelayApp({ children }: { children: ReactNode }) {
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
  if (!reloading) return <Relay>{children}</Relay>;
  return (
    <main className="grid min-h-screen place-content-center justify-items-center gap-4 text-sm text-muted-foreground">
      <p role="status">Reloading…</p>
      <Button variant="outline" onClick={() => location.reload()}>
        Reload
      </Button>
    </main>
  );
}

function Relay({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const path = readPath(pathname);
  const view = path.screen;
  const navigate = useNavigate();
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true),
    [leaving, setLeaving] = useState(false),
    // Null until the first list arrives.
    [workspaces, setWorkspaces] = useState<Workspace[] | null>(null),
    [listFailed, setListFailed] = useState(false),
    [onboardingConversation, setOnboardingConversation] = useState(""),
    [chatOpen, setChatOpen] = useState(false),
    [error, setError] = useState(""),
    [running, setRunning] = useState(0),
    [revision, setRevision] = useState(0),
    [live, setLive] = useState(false),
    [connection, setConnection] = useState<Connection | null>(null),
    [members, setMembers] = useState<Member[]>([]),
    [badge, setBadge] = useState(0),
    [invite, setInvite] = useState("");
  /** The query of the email link that opened the app. */
  const emailLink = useRef("");
  /** What the entry page opens next. */
  const entryScreen = useRef<Screen>("inbox");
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
  // Addresses made before workspaces had numbers hold the id.
  const workspace = workspaces?.find(
    (w) => String(w.number) === path.workspace || w.id === path.workspace,
  );
  const oldAddress = !!workspace && workspace.id === path.workspace;
  const wid = workspace?.id ?? "";
  const workspaceScope = useRef(wid);
  workspaceScope.current = wid;
  /** Where people go when the address names no workspace of theirs. */
  const home =
    workspaces?.find((w) => w.id === localStorage.getItem("workspace")) ??
    workspaces?.[0];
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
    const list = await api<Workspace[]>("/workspaces");
    setWorkspaces(list);
    return list;
  }, []);
  useEffect(() => {
    emailLink.current = location.search;
    const query = new URLSearchParams(location.search);
    setInvite(query.get("invite") || "");
    const verifying = query.has("verify");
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
    if (user)
      loadWorkspaces().catch((e) => {
        setListFailed(true);
        setError(e.message);
      });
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
  const number = workspace?.number;
  useEffect(() => {
    if (!oldAddress) return;
    const rest = pathname.split("/").slice(3).join("/");
    navigate(screenPath(number, rest) + location.search, { replace: true });
  }, [oldAddress, number, pathname, navigate]);
  const homeNumber = home?.number;
  useEffect(() => {
    if (!user || pathname !== "/" || !homeNumber) return;
    // The query keeps an invitation link working after a reload.
    navigate(screenPath(homeNumber, entryScreen.current) + location.search, {
      replace: true,
    });
    entryScreen.current = "inbox";
  }, [user, pathname, homeNumber, navigate]);
  /** Opens a workspace that is new to the list. */
  const openNewWorkspace = async (id: string, screen: Screen) => {
    localStorage.setItem("workspace", id);
    // The entry page moves on by itself once the list arrives.
    if (pathname === "/") entryScreen.current = screen;
    const list = await loadWorkspaces();
    if (pathname !== "/")
      navigate(screenPath(list.find((w) => w.id === id)?.number, screen));
  };
  const create = async (name: string) => {
    const w = await api<{ id: string }>("/workspaces", "POST", { name });
    await openNewWorkspace(w.id, "setup");
  };
  useLanding(pathname);
  useLayoutEffect(() => {
    // Braces matter: newer browsers return a promise here, not a clean-up.
    window.scrollTo(0, 0);
  }, [view]);
  // The menu needs the list too: without it, its links have nowhere to lead.
  const opening = loading || (!!user && !workspaces && !listFailed);
  // The entry page may lead to signing in or to an invitation instead.
  if (opening && !leaving && (path.workspace || (user && !invite)))
    return <AppSkeleton inbox={view === "inbox"} chat={!!path.item} />;
  if (opening || leaving)
    return (
      <main className="grid min-h-screen place-items-center text-sm text-muted-foreground">
        <p role="status" className="skeleton">
          {leaving ? "Signing out…" : "Opening your workspace…"}
        </p>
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
    pathTo: (screen: Screen) =>
      screenPath(number ?? homeNumber ?? path.workspace, screen),
    canManageWorkspace: !!workspace && workspace.role !== "agent",
    unread: badge,
  };
  const relay: RelayValue | undefined = workspace && {
    user,
    workspace,
    base,
    connection,
    members,
    revision,
    busy,
    run,
    refresh: async () => {
      await refresh();
      await loadWorkspaces();
    },
    pathTo: (screen) => screenPath(workspace.number, screen),
    open: (screen) => navigate(screenPath(workspace.number, screen)),
    draftStore,
    onboardingConversation,
    setOnboardingConversation,
    setChatOpen,
  };
  const heading = screenHeading(
    view,
    workspace,
    !!workspaces && !path.workspace,
  );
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
            // A new page load drops everything held for this account. An unused
            // email link still works after it.
            stopBackLayers();
            setLeaving(true);
            location.replace(`/${emailLink.current}`);
          })
        }
      />
      {screen !== "phone" && <WorkspaceSidebar {...navigation} />}
      <main className="min-w-0">
        <div
          className={`workspace-content ${view === "inbox" && workspace ? "inbox-page" : ""}`}
        >
          {heading && (
            <div className="page-heading flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 className="page-title">{heading.title}</h1>
                <p className="mt-2 text-base text-muted-foreground">
                  {heading.hint}
                </p>
              </div>
              {workspace && (view === "settings" || view === "users") && (
                <div className="workspace-controls flex items-center gap-2 min-w-0">
                  <Select
                    aria-label="Switch workspace"
                    value={wid}
                    onValueChange={(value) => {
                      // Stay on the same screen. User management is not
                      // open to agents, so they land on Settings instead.
                      const chosen = workspaces?.find((w) => w.id === value);
                      const next =
                        view === "settings"
                          ? `settings/${path.item}`
                          : chosen?.role === "agent"
                            ? "settings/business"
                            : "users";
                      navigate(screenPath(chosen?.number, next));
                    }}
                    className="workspace-select"
                  >
                    {workspaces?.map((w) => (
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
          {workspace && connection?.payment_blocked && (
            <PaymentAlert
              waba={connection.waba_id}
              busy={busy}
              onFixed={() =>
                run(async () => {
                  await api(`${base}/payment-alert`, "DELETE");
                  await refresh();
                })
              }
            />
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
                      emailLink.current = "";
                      forgetInvite(invite);
                      await openNewWorkspace(joined.id, "inbox");
                    })
                  }
                >
                  Accept invitation
                </Button>
              </CardContent>
            </Card>
          )}
          {!workspaces ||
          oldAddress ||
          (!workspace && !path.workspace && home) ? null : !workspace &&
            path.workspace ? (
            <ScreenNotice
              title="This workspace is not available"
              hint="It may have been removed, or your account may not have access to it."
              action={home ? "Go to Team Inbox" : "Continue"}
              href={screenPath(homeNumber, "inbox")}
            />
          ) : !workspace && invite ? (
            <p className="text-sm text-muted-foreground">
              {invitation && user.email !== invitation.email
                ? `Sign out and use ${invitation.email} to accept this invitation.`
                : invitationError
                  ? "Ask your administrator to resend the invitation."
                  : "Accept your invitation to open the team inbox."}
            </p>
          ) : !workspace || !relay ? (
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
          ) : workspace.role === "agent" && managerScreens.includes(view) ? (
            <ScreenNotice
              title="Only owners and admins can open this page"
              hint="Ask an owner or admin of this workspace if you need it."
              action="Go to Team Inbox"
              href={screenPath(number, "inbox")}
            />
          ) : (
            <RelayContext.Provider key={wid} value={relay}>
              {children}
            </RelayContext.Provider>
          )}
        </div>
      </main>
      {screen === "phone" && <MobileNavigation {...navigation} />}
    </div>
  );
}

/** The heading above a screen. Some screens draw their own. */
function screenHeading(
  view: string,
  workspace: Workspace | undefined,
  entry: boolean,
) {
  if (!workspace)
    return entry
      ? {
          title: "Team Inbox",
          hint: "Every conversation. One connected team.",
        }
      : undefined;
  const agent = workspace.role === "agent";
  if (view === "campaigns")
    return {
      title: "Campaigns",
      hint: "Reach your customers with messages that matter.",
    };
  if (view === "contacts")
    return {
      title: "Contacts",
      hint: "A home for your customer relationships.",
    };
  if (agent && (view === "templates" || view === "quick-replies"))
    return {
      title: "Automations",
      hint: "Automated replies and workflow tools are planned for a future release.",
    };
  if (view === "users" && !agent)
    return {
      title: "User Management",
      hint: "Set up your business, invite teammates and connect WhatsApp.",
    };
  if (view === "settings")
    return { title: "Settings", hint: `${workspace.name} workspace` };
}

function ScreenNotice({
  title,
  hint,
  action,
  href,
}: {
  title: string;
  hint: string;
  action: string;
  href: string;
}) {
  return (
    <section className="m-auto max-w-lg px-4 py-16 text-center">
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="mt-2 text-muted-foreground">{hint}</p>
      <Button asChild className="mt-5">
        <ScreenLink href={href}>{action}</ScreenLink>
      </Button>
    </section>
  );
}
