"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  ExternalLink,
  MessageCircle,
  RefreshCw,
  Settings,
  X,
} from "lucide-react";
import { api, type Workspace } from "@/lib/api";
import { BusinessProfile } from "@/components/business-profile";
import { EmbeddedSignup } from "@/components/embedded-signup";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/ui/skeleton";
import { SetupBones } from "@/components/loading";

type Progress = {
  local: boolean;
  business_saved: boolean;
  connection_path: string;
  account_connected: boolean;
  first_message_received: boolean;
  first_reply_delivered: boolean;
  conversation_id: string;
  reply_state: string;
  business_number: string;
  contact_url: string;
};
const paths = [
  ["dedicated", "A new dedicated number"],
  ["business_app", "I use the WhatsApp Business app"],
  ["api_provider", "I use another API provider"],
] as const;

function useOnboardingProgress(base: string, revision: number) {
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState("");
  const latest = useRef(0);
  const load = useCallback(async () => {
    const request = ++latest.current;
    try {
      const next = await api<Progress>(`${base}/onboarding`);
      if (request === latest.current) {
        setProgress(next);
        setError("");
      }
    } catch (failure) {
      if (request === latest.current) {
        setError(
          failure instanceof Error
            ? failure.message
            : "Setup status is unavailable.",
        );
      }
    }
  }, [base]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [load, revision]);
  return { progress, error, load };
}

/** Shown in Settings until the first reply has been delivered. */
export function SetupBanner({
  base,
  revision,
  onContinue,
}: {
  base: string;
  revision: number;
  onContinue: () => void;
}) {
  const { progress } = useOnboardingProgress(base, revision);
  if (!progress) return null;
  const steps = [
    [progress.business_saved, "add your business details"],
    [progress.account_connected, "connect WhatsApp"],
    [progress.first_message_received, "receive a test message"],
    [progress.first_reply_delivered, "send your first reply"],
  ] as const;
  const next = steps.find(([done]) => !done);
  if (!next) return null;
  return (
    <section
      aria-label="Finish setting up"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white px-4 py-3"
    >
      <div>
        <p className="font-semibold">Finish setting up</p>
        <p className="text-sm text-muted-foreground">
          {steps.filter(([done]) => done).length} of 4 done. Next: {next[1]}.
        </p>
      </div>
      <Button onClick={onContinue}>Continue setup</Button>
    </section>
  );
}

function deliveryText(progress: Progress) {
  if (progress.first_reply_delivered) {
    return progress.local
      ? "Simulated conversation complete"
      : "Your first reply was delivered";
  }
  switch (progress.reply_state) {
    case "failed":
      return "Reply failed. Review the failure in the conversation and send a new reply.";
    case "uncertain":
    case "confirmed":
      return "Delivery couldn’t be confirmed. Review the delivery status in the conversation.";
    case "queued":
    case "sending":
    case "retrying":
      return "Sending your first reply…";
    case "sent":
      return "Sent. Waiting for the delivery receipt.";
    default:
      return "Send a reply to this message to finish setting up your inbox.";
  }
}

export function OnboardingThread({
  base,
  revision,
  conversation,
  onTeam,
}: {
  base: string;
  revision: number;
  conversation: string;
  onTeam: () => void;
}) {
  const { progress, error, load } = useOnboardingProgress(base, revision);
  // Closing is remembered per workspace on this browser.
  const dismissedKey = `first-conversation-closed:${base}`;
  const [closed, setClosed] = useState(
    () => localStorage.getItem(dismissedKey) === "1",
  );
  const delivered = !!progress?.first_reply_delivered;
  if (
    // Until progress arrives, a closed banner stays hidden rather than flashing.
    (closed && (delivered || !progress)) ||
    (progress &&
      (!progress.account_connected ||
        progress.conversation_id !== conversation))
  ) {
    return null;
  }
  return (
    <aside
      aria-label="First conversation setup"
      className="mx-3 mb-2 flex flex-wrap items-center gap-3 rounded-lg border border-l-4 border-l-foreground bg-card px-3 py-3 text-sm shadow-sm"
    >
      <span
        aria-hidden="true"
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted"
      >
        {delivered ? (
          <Check className="size-4" />
        ) : (
          <MessageCircle className="size-4" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          {progress?.local
            ? "Simulation · First conversation"
            : "First conversation"}
        </p>
        <p role="status">
          {progress
            ? deliveryText(progress)
            : error
              ? "Setup status is unavailable."
              : "Checking setup progress…"}
        </p>
      </div>
      {error && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void load()}
        >
          Refresh setup status
        </Button>
      )}
      {delivered && (
        <>
          <Button type="button" variant="outline" size="sm" onClick={onTeam}>
            Invite a teammate (optional)
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close banner"
            onClick={() => {
              localStorage.setItem(dismissedKey, "1");
              setClosed(true);
            }}
          >
            <X aria-hidden="true" />
          </Button>
        </>
      )}
    </aside>
  );
}

export function Onboarding({
  base,
  workspace,
  revision,
  refreshWorkspace,
  onSettings,
  onTeam,
  onInbox,
  onConversation,
  simulator,
}: {
  base: string;
  workspace: Workspace;
  revision: number;
  refreshWorkspace: () => Promise<void>;
  onSettings: () => void;
  onTeam: () => void;
  onInbox: () => void;
  onConversation: (id: string) => void;
  simulator: ReactNode;
}) {
  const { progress, error, load } = useOnboardingProgress(base, revision);
  const [editingBusiness, setEditingBusiness] = useState(false);
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const task = useRef<HTMLDivElement>(null);
  const focusNextTask = useRef(false);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);

  async function change(action: () => Promise<void>) {
    setBusy(true);
    setActionError("");
    try {
      await action();
      await load();
    } catch (failure) {
      setActionError(
        failure instanceof Error
          ? failure.message
          : "Could not save your changes. Try again.",
      );
    } finally {
      setPendingPath(null);
      setBusy(false);
    }
  }

  const stage =
    !progress?.business_saved || editingBusiness
      ? 0
      : !progress.account_connected
        ? 1
        : !progress.first_message_received || !progress.first_reply_delivered
          ? 2
          : 3;
  const milestone = [
    { label: "Your business", done: progress?.business_saved },
    { label: "Connect WhatsApp", done: progress?.account_connected },
    { label: "Receive a test message", done: progress?.first_message_received },
    { label: "Send your first reply", done: progress?.first_reply_delivered },
  ];
  const path = pendingPath ?? progress?.connection_path;
  const complete =
    progress?.account_connected &&
    progress.first_message_received &&
    progress.first_reply_delivered;
  const currentStep =
    stage === 2 && progress?.first_message_received ? 3 : stage;
  useEffect(() => {
    if (focusNextTask.current) {
      focusNextTask.current = false;
      task.current?.focus({ preventScroll: true });
    }
  }, [stage, editingBusiness]);

  const stepperComplete = complete && !editingBusiness;
  const stepLabel = stepperComplete
    ? "Setup complete"
    : `Step ${currentStep + 1} of 4`;

  function showBusinessDetails(editing: boolean) {
    focusNextTask.current = true;
    setEditingBusiness(editing);
  }

  async function copyTestLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setActionError("");
    } catch {
      setActionError(
        "Could not copy the link. Open the WhatsApp link to share it.",
      );
    }
  }

  return (
    <section
      aria-label="Inbox setup"
      className="mx-auto max-w-5xl min-w-0 space-y-6 pb-8"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <h1 ref={title} tabIndex={-1} className="page-title">
            Set up your WhatsApp inbox
          </h1>
          <p className="break-words text-base text-muted-foreground">
            Progress is saved for {workspace.name}.
          </p>
          {progress?.local && (
            <p className="text-sm font-medium text-primary">
              Simulation · No real messages
            </p>
          )}
        </div>
        <Button variant="outline" onClick={onInbox}>
          Go to inbox
        </Button>
      </header>
      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 rounded-lg border p-4 text-sm text-destructive"
        >
          <p>{error}</p>
          <Button variant="outline" onClick={() => void load()}>
            Retry setup status
          </Button>
        </div>
      )}
      {!progress && !error && (
        <Loading label="Loading saved setup…">
          <SetupBones />
        </Loading>
      )}
      {progress && (
        <div className="min-w-0 space-y-6">
          <div className="space-y-3">
            <p className="text-center text-sm font-semibold">{stepLabel}</p>
            <ol
              aria-label="Setup milestones"
              className="grid grid-cols-2 gap-y-4 sm:grid-cols-4"
            >
              {milestone.map(({ label, done }, index) => {
                const active = index === currentStep && !stepperComplete;
                const canEditBusiness = index === 0 && done && !active;
                const marker = (
                  <span
                    aria-hidden="true"
                    className={`flex size-8 items-center justify-center rounded-full border text-xs font-semibold ${
                      active || done
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-muted text-muted-foreground"
                    }`}
                  >
                    {done && !active ? <Check size={16} /> : index + 1}
                  </span>
                );
                return (
                  <li
                    key={label}
                    aria-current={active ? "step" : undefined}
                    className="relative flex min-w-0 flex-col items-center gap-2 px-2 text-center text-sm"
                  >
                    {index < milestone.length - 1 && (
                      <span
                        aria-hidden="true"
                        className={`absolute left-1/2 top-4 ml-6 hidden h-px w-[calc(100%_-_3rem)] sm:block ${
                          done ? "bg-primary" : "bg-border"
                        }`}
                      />
                    )}
                    {canEditBusiness ? (
                      <button
                        type="button"
                        className="relative flex min-h-11 max-w-full cursor-pointer flex-col items-center gap-2 rounded-sm font-medium text-primary underline decoration-muted-foreground underline-offset-4 hover:decoration-primary"
                        onClick={() => showBusinessDetails(true)}
                      >
                        {marker}
                        <span>{label}</span>
                      </button>
                    ) : (
                      <>
                        {marker}
                        <span
                          className={
                            active ? "font-semibold" : "text-muted-foreground"
                          }
                        >
                          {label}
                        </span>
                      </>
                    )}
                    {done && !active && (
                      <span className="sr-only">Complete</span>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
          <div ref={task} tabIndex={-1} className="min-w-0">
            {stage === 0 ? (
              <div className="space-y-3">
                {editingBusiness && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="px-0"
                    onClick={() => showBusinessDetails(false)}
                  >
                    <ArrowLeft aria-hidden="true" />
                    {progress.account_connected
                      ? "Return to setup"
                      : "Return to WhatsApp setup"}
                  </Button>
                )}
                <BusinessProfile
                  setup
                  workspace={workspace}
                  base={base}
                  refresh={async () => {
                    await refreshWorkspace();
                    focusNextTask.current = true;
                    await load();
                    setEditingBusiness(false);
                  }}
                />
              </div>
            ) : (
              <div className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
                {stage === 1 && (
                  <>
                    <h2 className="text-xl font-semibold">Connect WhatsApp</h2>
                    {progress.local ? (
                      <>
                        <fieldset disabled={busy} className="min-w-0">
                          <legend className="mb-2 text-base">
                            Which number does your business use?
                          </legend>
                          <div className="space-y-2">
                            {paths.map(([value, label]) => (
                              <label
                                key={value}
                                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border p-3 has-checked:border-primary has-checked:bg-accent"
                              >
                                <input
                                  type="radio"
                                  name="connection-path"
                                  className="accent-primary"
                                  value={value}
                                  checked={path === value}
                                  onChange={() => {
                                    setPendingPath(value);
                                    void change(() =>
                                      api(`${base}/onboarding`, "PUT", {
                                        connection_path: value,
                                      }),
                                    );
                                  }}
                                />
                                {label}
                              </label>
                            ))}
                          </div>
                        </fieldset>
                        {(path === "business_app" ||
                          path === "api_provider") && (
                          <div className="space-y-1 rounded-lg border bg-muted/40 p-4">
                            <h3 className="text-sm font-semibold">
                              {path === "business_app"
                                ? "WhatsApp Business app connection unavailable"
                                : "Provider migration unavailable"}
                            </h3>
                            <p className="text-sm text-muted-foreground">
                              {path === "business_app"
                                ? "Keep using the WhatsApp Business app or choose a different number for Relay."
                                : "Keep your current provider or choose a different number for Relay."}
                            </p>
                          </div>
                        )}
                        {path === "dedicated" && (
                          <div className="space-y-4 border-t pt-4">
                            <div className="space-y-1">
                              <h3 className="text-sm font-semibold">
                                Simulated setup
                              </h3>
                              <p className="text-sm text-muted-foreground">
                                Practice with a simulated number and inbox.
                              </p>
                            </div>
                            <Button
                              disabled={busy}
                              onClick={() =>
                                void change(async () => {
                                  await api(`${base}/connection`, "PUT", {
                                    mode: "fake",
                                  });
                                  focusNextTask.current = true;
                                  await refreshWorkspace();
                                })
                              }
                            >
                              Connect simulated WhatsApp
                            </Button>
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <EmbeddedSignup
                          key={base}
                          base={base}
                          intro={
                            <p>
                              Use your WhatsApp Business app number or connect a
                              new number. Meta will guide you through setup.
                            </p>
                          }
                          help={
                            <details className="group">
                              <summary className="flex w-fit cursor-pointer list-none items-center gap-1 rounded-md text-sm underline-offset-4 hover:underline max-md:min-h-11 [&::-webkit-details-marker]:hidden">
                                <ChevronRight
                                  aria-hidden="true"
                                  className="size-4 motion-safe:transition-transform group-open:rotate-90"
                                />
                                Already using another provider?
                              </summary>
                              <p className="mt-2 text-sm text-muted-foreground">
                                Relay cannot transfer or disconnect a number
                                from its current provider. Keep your existing
                                service or connect a different number.
                              </p>
                            </details>
                          }
                          onConnected={async () => {
                            focusNextTask.current = true;
                            await refreshWorkspace();
                            await load();
                          }}
                        />
                        <Button
                          variant="outline"
                          size="sm"
                          className="cursor-pointer"
                          onClick={onSettings}
                        >
                          <Settings aria-hidden="true" />
                          Advanced connection settings
                        </Button>
                      </>
                    )}
                  </>
                )}
                {stage === 2 && (
                  <>
                    <h2 className="text-xl font-semibold">
                      {progress.first_message_received
                        ? "Send your first reply"
                        : "Receive a test message"}
                    </h2>
                    {progress.first_message_received ? (
                      <>
                        <p role="status">{deliveryText(progress)}</p>
                        <Button
                          onClick={() =>
                            onConversation(progress.conversation_id)
                          }
                        >
                          Open first conversation{" "}
                          <ChevronRight aria-hidden="true" />
                        </Button>
                      </>
                    ) : (
                      <>
                        {progress.local ? (
                          <>
                            <p>
                              Simulate an incoming message to see it in your
                              inbox.
                            </p>
                            {simulator}
                          </>
                        ) : (
                          <>
                            {progress.business_number && (
                              <p className="text-lg font-semibold tabular-nums">
                                {progress.business_number}
                              </p>
                            )}
                            <p>
                              Send a message to your business from a separate
                              WhatsApp phone.
                            </p>
                            <p className="text-sm text-muted-foreground">
                              If Meta requires a payment method or account
                              action, complete it in{" "}
                              <a
                                href="https://business.facebook.com/latest/whatsapp_manager/"
                                target="_blank"
                                rel="noreferrer"
                                className="underline"
                              >
                                WhatsApp Manager
                              </a>
                              .
                            </p>
                            {progress.contact_url && (
                              <div className="flex flex-wrap gap-2">
                                <Button
                                  onClick={() =>
                                    void copyTestLink(progress.contact_url)
                                  }
                                >
                                  {copied ? "Link copied" : "Copy test link"}
                                </Button>
                                <Button variant="outline" asChild>
                                  <a
                                    href={progress.contact_url}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    Open WhatsApp contact{" "}
                                    <ExternalLink aria-hidden="true" />
                                  </a>
                                </Button>
                              </div>
                            )}
                          </>
                        )}
                        <p
                          role="status"
                          className="text-sm text-muted-foreground"
                        >
                          Waiting for your{" "}
                          {progress.local ? "simulated " : "test "}message…
                        </p>
                      </>
                    )}
                  </>
                )}
                {stage === 3 && (
                  <>
                    <h2 className="text-xl font-semibold">
                      {deliveryText(progress)}
                    </h2>
                    <p>
                      {progress.local
                        ? "You can keep practicing in the simulated inbox."
                        : "Your inbox is ready for customer conversations."}
                    </p>
                    <Button variant="outline" onClick={onTeam}>
                      Invite a teammate (optional)
                    </Button>
                  </>
                )}
                {actionError && (
                  <p role="alert" className="text-sm text-destructive">
                    {actionError}
                  </p>
                )}
              </div>
            )}
            {stage !== 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-3"
                disabled={busy}
                onClick={() => void load()}
              >
                <RefreshCw aria-hidden="true" />
                Check progress
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
