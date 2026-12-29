"use client";

import { TriangleAlert } from "lucide-react";
import { usePathname } from "next/navigation";
import { AgentPerformance } from "@/components/agent-performance";
import {
  AutomationsPage,
  type AutomationView,
} from "@/components/automations-page";
import { FakeMessage } from "@/components/fake-message";
import { Inbox } from "@/components/inbox";
import { Onboarding, OnboardingThread } from "@/components/onboarding";
import { useRelay } from "@/components/relay-context";
import { closeItem, openItem } from "@/components/screen-link";
import { Button } from "@/components/ui/button";
import { UpcomingSection } from "@/components/upcoming-section";
import { UserManagement } from "@/components/user-management";
import { readPath } from "@/lib/screens";

export function InboxScreen() {
  const {
    user,
    workspace,
    base,
    connection,
    members,
    revision,
    busy,
    run,
    open,
    draftStore,
    onboardingConversation,
    pathTo,
    setChatOpen,
  } = useRelay();
  const selected = readPath(usePathname()).item;
  if (connection && connection.status !== "connected")
    return (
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
          {workspace.role === "agent" && " Ask an owner or admin to reconnect."}
        </p>
        {workspace.role !== "agent" && (
          <Button
            className="mt-5 bg-foreground hover:bg-foreground/90"
            onClick={() => open("settings/whatsapp")}
          >
            Reconnect WhatsApp
          </Button>
        )}
      </section>
    );
  return (
    <Inbox
      key={`${workspace.id}:${onboardingConversation}`}
      selected={selected}
      onSelect={(id) =>
        openItem(pathTo(`inbox/${encodeURIComponent(id)}`), {
          parent: !selected,
        })
      }
      onClose={() => closeItem(pathTo("inbox"))}
      firstConversation={onboardingConversation}
      firstConversationBanner={
        onboardingConversation && workspace.role !== "agent" ? (
          <OnboardingThread
            key={base}
            base={base}
            conversation={onboardingConversation}
            revision={revision}
            onTeam={() => open("users")}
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
  );
}

export function SetupScreen() {
  const {
    workspace,
    base,
    revision,
    busy,
    run,
    refresh,
    open,
    setOnboardingConversation,
  } = useRelay();
  return (
    <Onboarding
      base={base}
      workspace={workspace}
      revision={revision}
      refreshWorkspace={refresh}
      onSettings={() => open("settings/business")}
      onTeam={() => open("users")}
      onInbox={() => {
        setOnboardingConversation("");
        open("inbox");
      }}
      simulator={<FakeMessage base={base} run={run} busy={busy} guided />}
      onConversation={(id) => {
        setOnboardingConversation(id);
        open(`inbox/${encodeURIComponent(id)}`);
      }}
    />
  );
}

export function ReportsScreen() {
  return <AgentPerformance base={useRelay().base} />;
}

export function UsersScreen() {
  const { user, workspace, base, revision, refresh } = useRelay();
  return (
    <UserManagement
      base={base}
      workspace={workspace}
      userId={user.id}
      revision={revision}
      onChanged={refresh}
    />
  );
}

export function AutomationsScreen({ view }: { view: AutomationView }) {
  const { workspace, base, open } = useRelay();
  if (workspace.role === "agent")
    return <UpcomingSection section="automation" />;
  return <AutomationsPage view={view} base={base} onNavigate={open} />;
}
