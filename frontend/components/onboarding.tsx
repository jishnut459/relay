"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Check, Circle, ExternalLink } from "lucide-react";
import { api, type Workspace } from "@/lib/api";
import { BusinessProfile } from "@/components/business-profile";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";

type Progress = {
  local: boolean;
  mode: string;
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
];
export function Onboarding({
  base,
  workspace,
  revision,
  refreshWorkspace,
  onSettings,
  onTeam,
  onConversation,
  simulator,
}: {
  base: string;
  workspace: Workspace;
  revision: number;
  refreshWorkspace: () => Promise<void>;
  onSettings: () => void;
  onTeam: () => void;
  onConversation: (id: string) => void;
  simulator: ReactNode;
}) {
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  const mounted = useRef(true);
  const request = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const load = useCallback(async () => {
    const id = ++request.current;
    try {
      const value = await api<Progress>(`${base}/onboarding`);
      if (mounted.current && id === request.current) {
        setProgress(value);
        setError("");
      }
    } catch (e) {
      if (mounted.current && id === request.current)
        setError((e as Error).message);
    }
  }, [base]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [load, revision]);
  async function change(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      if (mounted.current) await load();
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  const ready = !!(
    progress?.account_connected &&
    progress.first_message_received &&
    progress.first_reply_delivered
  );
  return (
    <section
      aria-label="Inbox setup"
      className="max-w-4xl min-w-0 space-y-5 pb-8 [&_button]:max-w-full [&_button]:whitespace-normal [&_button]:h-auto [&_button]:min-h-9"
    >
      <div className="space-y-2">
        <h2 className="text-xl font-semibold">Finish setting up your inbox</h2>
        <p className="text-sm text-muted-foreground">
          Your saved progress stays with {workspace.name}. Return here whenever
          you are ready.
        </p>
        {progress && (
          <Badge
            variant="secondary"
            className="max-w-full whitespace-normal text-left"
          >
            {progress.local
              ? "Simulated walkthrough — no real messages or live acceptance"
              : "WhatsApp setup"}
          </Badge>
        )}
      </div>
      {error && (
        <div
          role="alert"
          className="rounded-lg border p-4 text-sm text-destructive"
        >
          {error}{" "}
          <Button variant="outline" onClick={() => void load()}>
            Retry setup status
          </Button>
        </div>
      )}
      {!progress ? (
        <p role="status">Loading saved setup…</p>
      ) : (
        <>
          <ol
            aria-label="Setup milestones"
            className="grid gap-3 sm:grid-cols-3"
          >
            {[
              ["Account connected", progress.account_connected],
              ["First message received", progress.first_message_received],
              ["First reply delivered", progress.first_reply_delivered],
            ].map(([label, done]) => (
              <li
                key={String(label)}
                className="rounded-lg border p-3 text-sm flex items-center gap-2"
              >
                {done ? (
                  <Check size={18} className="text-primary shrink-0" />
                ) : (
                  <Circle size={18} className="shrink-0" />
                )}
                <span>
                  {label}
                  <span className="block text-xs text-muted-foreground">
                    {done
                      ? progress.local
                        ? "Simulated evidence received"
                        : "Server evidence received"
                      : "Waiting for evidence"}
                  </span>
                </span>
              </li>
            ))}
          </ol>
          <BusinessProfile
            workspace={workspace}
            base={base}
            refresh={async () => {
              await refreshWorkspace();
              await load();
            }}
          />
          <Card>
            <CardHeader>
              <CardTitle>Choose your WhatsApp number path</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">
                You own your Meta business account and phone number. You pay
                Meta messaging charges directly; your SaaS subscription is
                separate.
              </p>
              <fieldset disabled={busy} className="min-w-0">
                <legend className="text-sm font-medium mb-2">
                  Which number will your business use?
                </legend>
                <div className="space-y-2">
                  {paths.map(([value, label]) => (
                    <label
                      key={value}
                      className="flex gap-3 items-center rounded-lg border p-3 text-sm cursor-pointer"
                    >
                      <input
                        type="radio"
                        name="connection-path"
                        value={value}
                        checked={
                          (pendingPath ?? progress.connection_path) === value
                        }
                        onChange={() => {
                          setPendingPath(value);
                          void change(() =>
                            api(`${base}/onboarding`, "PUT", {
                              connection_path: value,
                            }),
                          ).finally(() => {
                            if (mounted.current) setPendingPath(null);
                          });
                        }}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
              {progress.connection_path === "business_app" && (
                <p className="text-sm">
                  Connecting a WhatsApp Business app number through Coexistence
                  is not available yet. Keep using your app. You can choose a
                  separate new dedicated number.
                </p>
              )}
              {progress.connection_path === "api_provider" && (
                <p className="text-sm">
                  Moving a number from another API provider is not available
                  yet. Keep your current service. You can choose a separate new
                  dedicated number.
                </p>
              )}
              {progress.connection_path === "dedicated" && (
                <div className="space-y-3 text-sm">
                  <p>
                    Use a number your business controls and can verify. Guided
                    Meta signup is coming next.{" "}
                    {progress.local
                      ? "Try every inbox step safely with the local simulator."
                      : "An administrator can use the existing advanced manual connection in Workspace settings."}
                  </p>
                  {!progress.account_connected &&
                    (progress.local ? (
                      <Button
                        disabled={busy || !progress.business_saved}
                        onClick={() =>
                          void change(async () => {
                            await api(`${base}/connection`, "PUT", {
                              mode: "fake",
                            });
                            await refreshWorkspace();
                          })
                        }
                      >
                        Connect simulated WhatsApp
                      </Button>
                    ) : (
                      <Button onClick={onSettings}>
                        Advanced manual connection
                      </Button>
                    ))}
                  {!progress.business_saved && (
                    <p>Save your business profile and timezone first.</p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Your first support conversation</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              {!progress.account_connected ? (
                <p>Connect WhatsApp above to begin.</p>
              ) : (
                <>
                  {progress.local ? (
                    <>
                      <p>
                        Simulated business number: local demo only. It cannot
                        receive WhatsApp messages from a real phone. Use{" "}
                        <strong>Simulate message</strong> below to act as a
                        customer.
                      </p>
                      {!progress.first_message_received && simulator}
                    </>
                  ) : (
                    <>
                      <p>
                        Business number:{" "}
                        {progress.business_number ||
                          "Not available yet. Check your number in WhatsApp Manager; a phone number ID is not a dialable number."}
                      </p>
                      {progress.contact_url && (
                        <a
                          className="text-primary underline inline-flex items-center gap-2"
                          href={progress.contact_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Open WhatsApp contact <ExternalLink size={14} />
                        </a>
                      )}
                      <p>
                        Complete any required actions in WhatsApp Manager,
                        including your Meta payment setup. Send this business a
                        message from a separate WhatsApp phone.
                      </p>
                    </>
                  )}
                  {!progress.first_message_received ? (
                    <p role="status">
                      Waiting for the first {progress.local ? "simulated " : ""}
                      customer message… Progress updates automatically.
                    </p>
                  ) : (
                    <>
                      <p>
                        Your customer message is here. Open this conversation,
                        type a reply and press Send. You can return here to
                        check delivery.
                      </p>
                      <Button
                        onClick={() => onConversation(progress.conversation_id)}
                      >
                        Open first conversation
                      </Button>
                      {!progress.first_reply_delivered && (
                        <p role="status">
                          {["failed", "uncertain", "confirmed"].includes(
                            progress.reply_state,
                          )
                            ? "Delivery is not confirmed by a delivery receipt. Open the conversation to review the failure or resolve uncertainty before trying a new reply."
                            : progress.reply_state
                              ? "Waiting for a delivery receipt. A queued or accepted reply does not confirm delivery."
                              : "Waiting for your first reply."}
                        </p>
                      )}
                    </>
                  )}
                </>
              )}
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void load()}
              >
                Check progress
              </Button>
            </CardContent>
          </Card>
          {ready && (
            <Card>
              <CardHeader>
                <CardTitle>
                  {progress.local
                    ? "Simulated conversation complete"
                    : "Your first conversation is delivered"}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p>
                  {progress.local
                    ? "You completed the local walkthrough. This does not verify a live Meta connection or real delivery. "
                    : ""}
                  You can keep supporting customers yourself, or invite a
                  teammate.
                </p>
                <Button onClick={onTeam}>Invite a teammate (optional)</Button>
                <p>
                  After they accept, open the first conversation and use Manage
                  assignment to hand it over. They should sign in using a
                  separate browser profile.
                </p>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </section>
  );
}
