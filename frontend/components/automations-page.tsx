"use client";

import type { ReactNode } from "react";
import {
  emptyQuickReply,
  QuickReplyBody,
  QuickReplyTools,
  useQuickReplyLibrary,
} from "@/components/quick-reply-library";
import { WhatsAppTemplateLibrary } from "@/components/whatsapp-template-library";
import {
  AutomationHeader,
  type AutomationView,
} from "@/components/automation-header";
import { Button } from "@/components/ui/button";

export type { AutomationView };

function QuickReplies({
  base,
  header,
}: {
  base: string;
  header: (actions: ReactNode) => ReactNode;
}) {
  const library = useQuickReplyLibrary({ base });
  return (
    <>
      {header(
        !library.draft && !library.deleting && (
          <Button onClick={() => library.edit({ ...emptyQuickReply })}>
            Create
          </Button>
        ),
      )}
      <section aria-label="Quick replies" className="max-w-4xl space-y-4">
        <QuickReplyTools library={library} canManage={false} />
        {library.error && (
          <p role="alert" className="quick-response-error">
            {library.error}
          </p>
        )}
        <QuickReplyBody library={library} canManage />
      </section>
    </>
  );
}

export function AutomationsPage({
  view,
  base,
  onNavigate,
}: {
  view: AutomationView;
  base: string;
  onNavigate: (view: AutomationView) => void;
}) {
  const header = (actions: ReactNode) => (
    <AutomationHeader
      title={view === "templates" ? "WhatsApp templates" : "Quick replies"}
      actions={actions}
      view={view}
      onNavigate={onNavigate}
    />
  );
  return (
    <div className="space-y-4">
      {view === "templates" ? (
        <WhatsAppTemplateLibrary base={base} header={header} />
      ) : (
        <QuickReplies base={base} header={header} />
      )}
    </div>
  );
}
