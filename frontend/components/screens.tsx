"use client";

import { TriangleAlert } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { AgentPerformance } from "@/components/agent-performance";
import {
  AutomationsPage,
  type AutomationView,
} from "@/components/automations-page";
import { FakeMessage } from "@/components/fake-message";
import { Inbox } from "@/components/inbox";
import { Onboarding, OnboardingThread } from "@/components/onboarding";
import { useRelay } from "@/components/relay-context";
import { closeItem, openItem, replaceItem } from "@/components/screen-link";
import { Button } from "@/components/ui/button";
import { UpcomingSection } from "@/components/upcoming-section";
import { UserManagement } from "@/components/user-management";
import { api, type Conversation } from "@/lib/api";
import { readPath } from "@/lib/screens";

/** An id the API never has, so the inbox says that the chat is not available. */
const missing = "missing";
const chatAddress =
  /^(\d{1,9}|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})$/i;

/**
 * The id of the chat that the address names by its number. While the API is
 * asked for it, this is the chat before, or undefined for the first one.
 */
function useAddressedChat(item: string) {
  const { base, run, revision, pathTo } = useRelay();
  const [ids, setIds] = useState<Record<string, string>>({});
  const id = !item ? "" : chatAddress.test(item) ? ids[item] : missing;
  const [last, setLast] = useState(id);
  if (id !== undefined && id !== last) setLast(id);
  const remember = (chat: Conversation) =>
    setIds((ids) => ({ ...ids, [chat.number]: chat.id }));
  const pending = id === undefined;
  useEffect(() => {
    if (!pending) return;
    let current = true;
    api<Conversation>(`${base}/conversations/${item}`)
      .then((chat) => {
        if (!current) return;
        remember(chat);
        // Links made before chats had numbers hold the id.
        if (String(chat.number) !== item)
          replaceItem(pathTo(`inbox/${chat.number}`));
      })
      .catch((e: Error & { status?: number }) => {
        if (!current) return;
        if (e.status === 403 || e.status === 404)
          return setIds((ids) => ({ ...ids, [item]: missing }));
        // The list still works. The next update tries again.
        setLast((last) => last ?? "");
        void run(() => Promise.reject(e));
      });
    return () => {
      current = false;
    };
    // The rest is new on every render and does not change the question.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, item, base, revision]);
  return { selected: id ?? last, remember };
}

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
  const { item } = readPath(usePathname());
  const { selected, remember } = useAddressedChat(item);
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
  if (selected === undefined)
    return (
      <p role="status" className="m-auto py-16 text-sm text-muted-foreground">
        Opening chat…
      </p>
    );
  return (
    <Inbox
      key={`${workspace.id}:${onboardingConversation}`}
      selected={selected}
      onSelect={(chat) => {
        remember(chat);
        openItem(pathTo(`inbox/${chat.number}`), { parent: !item });
      }}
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
