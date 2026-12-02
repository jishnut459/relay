"use client";

import { useEffect, useState } from "react";
import { WorkspaceHeader } from "@/components/workspace-header";
import { WorkspaceSidebar } from "@/components/workspace-sidebar";
import { Inbox } from "@/components/inbox";
import { createPreviewRequest, members, user } from "./fixtures";
import "./preview.css";

export function InboxPreview() {
  const [expanded, setExpanded] = useState(false);
  const [initialConversation, setInitialConversation] = useState<string>();
  const [request] = useState(createPreviewRequest);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setInitialConversation(
      window.matchMedia("(max-width: 1000px)").matches ? "" : "1",
    );
  }, []);

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await operation();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Preview action failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={`workspace-shell inbox-active relay-preview ${expanded ? "sidebar-expanded" : "sidebar-collapsed"}`}
    >
      <WorkspaceHeader
        user={user}
        role="owner"
        live={false}
        connected
        simulated
        preview
        busy={busy}
        onExpandNavigation={!expanded ? () => setExpanded(true) : undefined}
        onSettings={() => {}}
        onSignOut={() => {}}
        onInbox={() => setExpanded(false)}
      />
      <WorkspaceSidebar
        view="inbox"
        sidebarExpanded={expanded}
        setSidebarExpanded={setExpanded}
        navigate={() => setExpanded(false)}
        canManageWorkspace
        preview
      />
      <main className="min-w-0">
        <div className="workspace-content inbox-page">
          {error && <p role="alert">{error}</p>}
          {initialConversation !== undefined && (
            <Inbox
              base="/workspaces/preview"
              user={user}
              members={members}
              revision={0}
              connected
              canManageReplies={false}
              run={run}
              busy={busy}
              initialConversation={initialConversation}
              request={request}
            />
          )}
        </div>
      </main>
    </div>
  );
}
