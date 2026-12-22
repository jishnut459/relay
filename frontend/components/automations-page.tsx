"use client";

import {
  QuickReplyBody,
  QuickReplyTools,
  useQuickReplyLibrary,
} from "@/components/quick-reply-library";
import { WhatsAppTemplateLibrary } from "@/components/whatsapp-template-library";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type AutomationView = "quick-replies" | "templates";

function QuickReplies({ base }: { base: string }) {
  const library = useQuickReplyLibrary({ base });
  return (
    <section aria-label="Quick replies" className="max-w-4xl space-y-4">
      <QuickReplyTools library={library} canManage />
      {library.error && (
        <p role="alert" className="quick-response-error">
          {library.error}
        </p>
      )}
      <QuickReplyBody library={library} canManage />
    </section>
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
  return (
    <div className="space-y-4">
      <Tabs
        value={view}
        onValueChange={(next) => onNavigate(next as AutomationView)}
      >
        <TabsList aria-label="Automations">
          <TabsTrigger value="quick-replies">Quick replies</TabsTrigger>
          <TabsTrigger value="templates">Templates</TabsTrigger>
        </TabsList>
      </Tabs>
      <p className="text-sm text-muted-foreground">
        Automatic sending is coming soon
      </p>
      {view === "templates" ? (
        <WhatsAppTemplateLibrary base={base} />
      ) : (
        <QuickReplies base={base} />
      )}
    </div>
  );
}
