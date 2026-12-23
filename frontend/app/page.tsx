"use client";
import {
  useCallback,
  useEffect,
  useState,
  useRef,
  type FormEvent,
} from "react";
import {
  MessageCircle,
  Workflow,
  Plus,
  Radio,
  Users,
  Building2,
  TriangleAlert,
  ChevronRight,
  ShieldCheck,
  Check,
  Sparkles,
  Megaphone,
  ContactRound,
  Eye,
  EyeOff,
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
import { AgentPerformance } from "@/components/agent-performance";
import { WorkspaceHeader } from "@/components/workspace-header";
import { WorkspaceSidebar } from "@/components/workspace-sidebar";
import { MetaPreparation } from "@/components/meta-preparation";
import { EmbeddedSignup } from "@/components/embedded-signup";
import { InboxDialogContent } from "@/components/inbox-dialog";
import { AutomationsPage } from "@/components/automations-page";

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
    [onboardingConversation, setOnboardingConversation] = useState(""),
    [sidebarExpanded, setSidebarExpanded] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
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
  const create = async (name: string) => {
    const w = await api<{ id: string }>("/workspaces", "POST", { name });
    await loadWorkspaces();
    setWid(w.id);
    setView("setup");
  };
  const [settingsSection, setSettingsSection] =
    useState<SettingsSection>("business");
  const navigate = (nextView: string) => {
    if (nextView === "settings") setSettingsSection("business");
    setView(nextView);
    if (window.matchMedia("(max-width: 720px)").matches) {
      setSidebarExpanded(false);
    }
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
  return (
    <div
      className={`workspace-shell ${view === "inbox" && workspace ? "inbox-active" : ""} ${view === "setup" ? "setup-active" : ""} ${sidebarExpanded ? "sidebar-expanded" : "sidebar-collapsed"}`}
    >
      <WorkspaceHeader
        user={user}
        role={workspace?.role}
        live={live}
        busy={busy}
        onExpandNavigation={
          (view === "inbox" || view === "setup") && !sidebarExpanded
            ? () => setSidebarExpanded(true)
            : undefined
        }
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
            setSidebarExpanded(false);
          })
        }
      />
      <WorkspaceSidebar
        view={view}
        sidebarExpanded={sidebarExpanded}
        setSidebarExpanded={setSidebarExpanded}
        navigate={navigate}
        canManageWorkspace={!!workspace && workspace.role !== "agent"}
        unread={badge}
      />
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
                      history.replaceState(null, "", "/");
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
                initialConversation={onboardingConversation}
                firstConversationBanner={
                  onboardingConversation && workspace.role !== "agent" ? (
                    <OnboardingThread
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
              />
            </>
          )}
        </div>
      </main>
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

type AuthField = "email" | "password" | "confirmPassword";
type AuthFieldErrors = Partial<Record<AuthField, string[]>>;

function newPasswordErrors(password: string) {
  if (!password) return ["Enter a password."];

  const errors: string[] = [];
  if ([...password].length < 8) errors.push("Use at least 8 characters.");
  if (new TextEncoder().encode(password).length > 72) {
    errors.push("Your password is too long. Try a shorter password.");
  }
  if (!/\p{Lu}/u.test(password)) errors.push("Add an uppercase letter.");
  if (!/\p{Ll}/u.test(password)) errors.push("Add a lowercase letter.");
  if (!/\p{Nd}/u.test(password)) errors.push("Add a number.");
  if (/([\s\S])\1\1/u.test(password)) {
    errors.push("Avoid using the same character three times in a row.");
  }
  return errors;
}

function validateNewPasswordForm(
  form: HTMLFormElement,
  data: FormData,
  signup: boolean,
): AuthFieldErrors {
  const errors: AuthFieldErrors = {};
  const password = String(data.get("password") ?? "");
  if (signup) {
    const email = form.elements.namedItem("email");
    if (email instanceof HTMLInputElement) {
      if (!email.value.trim()) errors.email = ["Enter your work email."];
      else if (email.validity.typeMismatch || email.value.length > 254) {
        errors.email = ["Enter a valid email address."];
      }
    }
  }
  const passwordErrors = newPasswordErrors(password);
  if (passwordErrors.length) errors.password = passwordErrors;
  if (signup) {
    const confirmation = String(data.get("confirmPassword") ?? "");
    if (!confirmation) errors.confirmPassword = ["Re-enter your password."];
    else if (confirmation !== password) {
      errors.confirmPassword = ["Passwords do not match."];
    }
  }
  return errors;
}

function AuthErrors({ id, errors }: { id: string; errors?: string[] }) {
  if (!errors?.length) return null;
  return (
    <ul id={id} className="space-y-1 text-sm text-red-700" aria-live="polite">
      {errors.map((error) => (
        <li key={error}>{error}</li>
      ))}
    </ul>
  );
}

function AuthPasswordField({
  name,
  label,
  currentPassword = false,
  hint,
  errors,
}: {
  name: "password" | "confirmPassword";
  label: string;
  currentPassword?: boolean;
  hint?: string;
  errors?: string[];
}) {
  const [visible, setVisible] = useState(false);
  const description = [
    hint && `${name}-hint`,
    errors?.length && `${name}-errors`,
  ]
    .filter(Boolean)
    .join(" ");
  const visibilityLabel = `${visible ? "Hide" : "Show"} ${name === "password" ? "password" : "password confirmation"}`;

  return (
    <div className="space-y-2">
      <label htmlFor={name}>{label}</label>
      <div className="relative">
        <Input
          id={name}
          name={name}
          type={visible ? "text" : "password"}
          autoComplete={currentPassword ? "current-password" : "new-password"}
          required
          aria-invalid={errors?.length ? true : undefined}
          aria-describedby={description || undefined}
          maxLength={currentPassword ? 72 : undefined}
          className="pe-12"
          spellCheck={false}
          autoCapitalize="none"
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute end-0 top-0 text-muted-foreground"
          aria-label={visibilityLabel}
          aria-controls={name}
          onClick={() => setVisible((previous) => !previous)}
        >
          {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </Button>
      </div>
      {hint && (
        <p id={`${name}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      <AuthErrors id={`${name}-errors`} errors={errors} />
    </div>
  );
}

function Auth({
  onAuth,
  invitation,
  invitationError,
}: {
  onAuth: (u: User) => void;
  invitation: InvitationPreview | null;
  invitationError: string;
}) {
  const [mode, setMode] = useState("login"),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [token, setToken] = useState(""),
    [fieldErrors, setFieldErrors] = useState<AuthFieldErrors>({});
  useEffect(() => {
    const t = new URLSearchParams(location.search).get("reset");
    if (t) {
      setToken(t);
      setMode("confirm");
    }
  }, []);
  useEffect(() => {
    if (invitation) setMode("signup");
  }, [invitation]);
  const signup = mode === "signup";
  const newPassword = signup || mode === "confirm";

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setNotice("");
    const form = e.currentTarget;
    const data = new FormData(form);
    if (newPassword) {
      const errors = validateNewPasswordForm(form, data, signup);
      setFieldErrors(errors);
      const firstInvalid = Object.keys(errors)[0];
      if (firstInvalid) {
        const input = form.elements.namedItem(firstInvalid);
        if (input instanceof HTMLInputElement) {
          requestAnimationFrame(() => input.focus());
        }
        return;
      }
    }
    const email = String(data.get("email") ?? "");
    const password = String(data.get("password") ?? "");
    setBusy(true);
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
      <section className="auth-showcase hidden lg:flex flex-col justify-between">
        <div className="flex gap-3 items-center text-2xl font-semibold">
          <MessageCircle /> Relay.
        </div>
        <div>
          <Badge
            variant="outline"
            className="bg-white/80 text-primary border-primary/20 mb-6 gap-1.5"
          >
            <Sparkles size={12} /> YOUR TEAM, BETTER CONNECTED
          </Badge>
          <h1 className="text-5xl leading-[1.12] max-w-lg tracking-tight">
            Small messages.
            <br />
            <span className="text-primary">Big connections.</span>
          </h1>
          <p className="text-muted-foreground mt-5 text-base leading-relaxed max-w-sm">
            One workspace for your WhatsApp conversations, your team, and the
            customers who count on you.
          </p>
          <div className="auth-preview mt-9 rounded-2xl bg-white border p-6 max-w-sm">
            <div className="flex gap-3 items-center mb-5">
              <span className="bg-accent text-primary p-2 rounded-full">
                <Users size={19} />
              </span>
              <div>
                <strong className="text-sm">All together now</strong>
                <p className="text-xs text-muted-foreground">
                  A shared space for your team
                </p>
              </div>
            </div>
            <div className="rounded-xl rounded-bl-none bg-muted p-3 text-sm w-fit">
              Hi! Can someone help with my order?
            </div>
            <div className="rounded-xl rounded-br-none bg-accent text-accent-foreground p-3 text-sm ml-8 mt-3">
              Of course. You’re in the right place. ✓✓
            </div>
          </div>
        </div>
        <p className="text-xs text-muted-foreground flex items-center gap-2">
          <ShieldCheck size={15} /> Built for thoughtful customer support.
        </p>
      </section>
      <section className="auth-form flex items-center justify-center p-(--page-gutter) bg-white">
        <div className="w-full max-w-sm">
          <div className="lg:hidden mb-10 flex gap-2 items-center font-bold text-2xl text-primary">
            <MessageCircle />
            Relay.
          </div>
          <h2 className="page-title">
            {invitation
              ? `Join ${invitation.workspace}`
              : mode === "signup"
                ? "Your team starts here"
                : mode === "reset"
                  ? "Forgot your password?"
                  : mode === "confirm"
                    ? "Choose a new password"
                    : "Welcome back"}
          </h2>
          <p className="text-muted-foreground text-sm mt-3 mb-8">
            {invitation
              ? `Create an account or sign in as ${invitation.email}, then accept your team invitation.`
              : mode === "signup"
                ? "Create an account. Bring your conversations together."
                : mode === "login"
                  ? "Sign in to pick up the conversation."
                  : "We’ll help you get back to your workspace."}
          </p>
          {invitationError && (
            <p role="alert" className="text-sm text-red-800 mb-4">
              {invitationError}
            </p>
          )}
          <form
            onSubmit={submit}
            noValidate={newPassword}
            onChange={(event) => {
              if (newPassword && Object.keys(fieldErrors).length) {
                const form = event.currentTarget;
                setFieldErrors(
                  validateNewPasswordForm(form, new FormData(form), signup),
                );
              }
            }}
            className="space-y-5"
          >
            {mode !== "confirm" && (
              <div className="space-y-2">
                <label htmlFor="email">Work email</label>
                <Input
                  id="email"
                  name="email"
                  key={invitation?.email || "email"}
                  defaultValue={invitation?.email}
                  readOnly={!!invitation}
                  type="email"
                  placeholder="you@yourbusiness.com"
                  autoComplete="email"
                  required
                  maxLength={254}
                  aria-invalid={signup && fieldErrors.email ? true : undefined}
                  aria-describedby={
                    signup && fieldErrors.email ? "email-errors" : undefined
                  }
                />
                {signup && (
                  <AuthErrors id="email-errors" errors={fieldErrors.email} />
                )}
              </div>
            )}
            {mode !== "reset" && (
              <AuthPasswordField
                key={mode}
                name="password"
                label="Password"
                currentPassword={!newPassword}
                hint={
                  newPassword
                    ? "Use at least 8 characters, including an uppercase letter, a lowercase letter, and a number. Avoid repeating a character three times in a row."
                    : undefined
                }
                errors={newPassword ? fieldErrors.password : undefined}
              />
            )}
            {signup && (
              <AuthPasswordField
                name="confirmPassword"
                label="Confirm password"
                errors={fieldErrors.confirmPassword}
              />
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
                setFieldErrors({});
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
