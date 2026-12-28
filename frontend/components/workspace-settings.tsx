"use client";

import { Check, Radio, Users } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { BusinessProfile } from "@/components/business-profile";
import { EmbeddedSignup } from "@/components/embedded-signup";
import { MetaPreparation } from "@/components/meta-preparation";
import { SetupBanner } from "@/components/onboarding";
import { useRelay } from "@/components/relay-context";
import { ScreenLink } from "@/components/screen-link";
import { SettingsRow } from "@/components/settings-row";
import { StatusPill } from "@/components/status-pill";
import { TeamMembers } from "@/components/team-members";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { WhatsAppIcon } from "@/components/ui/whatsapp-icon";
import { api, type MetaSetup } from "@/lib/api";
import {
  readPath,
  settingsSections,
  type SettingsSection,
} from "@/lib/screens";

/** Stays in place while the address moves between sections. */
export function WorkspaceSettings() {
  const {
    user,
    workspace,
    base,
    connection,
    members,
    revision,
    busy,
    run,
    refresh,
    pathTo,
    open,
  } = useRelay();
  const section = readPath(usePathname()).section || "business";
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
          onContinue={() => open("setup")}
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
                asChild
                variant={section === id ? "secondary" : "ghost"}
                className="justify-start"
                aria-current={section === id ? "page" : undefined}
              >
                <ScreenLink href={pathTo(`settings/${id}`)}>
                  {label}
                  {sectionDone[id] && (
                    <Check
                      aria-hidden="true"
                      className="ml-auto text-green-600"
                      strokeWidth={3}
                    />
                  )}
                </ScreenLink>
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
                  <TeamMembers base={base} members={members} userId={user.id} />
                </SettingsRow>
                {admin && (
                  <SettingsRow
                    title="Manage"
                    hint="Invite people and change roles."
                  >
                    <Button onClick={() => open("users")}>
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
