"use client";

import { useEffect, useState } from "react";
import { WorkspaceHeader } from "@/components/workspace-header";
import { WorkspaceSidebar } from "@/components/workspace-sidebar";
import { MobileNavigation } from "@/components/mobile-navigation";
import { Inbox } from "@/components/inbox";
import { useBackLayer } from "@/components/use-back-layer";
import { useDrafts } from "@/components/use-drafts";
import { useScreen, useTouchSizes } from "@/components/use-screen";
import { createPreviewRequest, members, user } from "./fixtures";

// Only the inbox works here, so its button has nowhere to go.
const navigation = {
  view: "inbox",
  pathTo: () => "/preview/inbox",
  canManageWorkspace: true,
  preview: true,
};

export function InboxPreview() {
  const [chatOpen, setChatOpen] = useState(false);
  const screen = useScreen();
  const touch = useTouchSizes();
  const phone = screen === "phone";
  // Undefined until someone chooses. The preview has one address for all chats.
  const [chosen, setSelected] = useState<string>();
  const selected = chosen ?? (phone ? "" : "1");
  useBackLayer(!!selected && phone, () => setSelected(""), !!selected);
  const [ready, setReady] = useState(false);
  const [request] = useState(createPreviewRequest);
  const [running, setRunning] = useState(0);
  const busy = running > 0;
  const [error, setError] = useState("");
  const draftStore = useDrafts("/workspaces/preview");

  useEffect(() => setReady(true), []);

  async function run(operation: () => Promise<void>) {
    setRunning((n) => n + 1);
    setError("");
    try {
      await operation();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Preview action failed.",
      );
    } finally {
      setRunning((n) => n - 1);
    }
  }

  // The server cannot know the screen, so it renders nothing to correct later.
  if (!ready) return null;
  return (
    <div
      data-screen={screen}
      data-touch={touch || undefined}
      className={`workspace-shell inbox-active ${chatOpen ? "chat-open" : ""}`}
    >
      <WorkspaceHeader
        user={user}
        role="owner"
        live={false}
        busy={busy}
        onSignOut={() => {}}
        onAvailability={() => {}}
        onAccountOpen={() => {}}
      />
      {screen !== "phone" && <WorkspaceSidebar {...navigation} />}
      <main className="min-w-0">
        <div className="workspace-content inbox-page">
          {error && <p role="alert">{error}</p>}
          <Inbox
            base="/workspaces/preview"
            draftStore={draftStore}
            user={user}
            members={members}
            revision={0}
            connected
            canManageReplies={false}
            role="owner"
            run={run}
            busy={busy}
            selected={selected}
            onSelect={(chat) => setSelected(chat.id)}
            onClose={() => setSelected("")}
            request={request}
            onChatOpenChange={setChatOpen}
          />
        </div>
      </main>
      {screen === "phone" && <MobileNavigation {...navigation} />}
    </div>
  );
}
