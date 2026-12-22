import type { ReactNode } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type AutomationView = "quick-replies" | "templates";

export function AutomationHeader({
  title,
  actions,
  view,
  onNavigate,
}: {
  title: string;
  actions?: ReactNode;
  view: AutomationView;
  onNavigate: (view: AutomationView) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">{title}</h1>
        {actions && <div className="flex gap-2">{actions}</div>}
      </div>
      <Tabs
        value={view}
        onValueChange={(next) => onNavigate(next as AutomationView)}
      >
        <TabsList aria-label="Automations">
          <TabsTrigger value="quick-replies">Quick replies</TabsTrigger>
          <TabsTrigger value="templates">Templates</TabsTrigger>
        </TabsList>
      </Tabs>
    </div>
  );
}
