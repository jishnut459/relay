"use client";

import {
  ChartNoAxesColumn,
  Check,
  ContactRound,
  Inbox as InboxIcon,
  Megaphone,
  PanelLeftOpen,
  Settings,
  Workflow,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";

export function WorkspaceSidebar({
  view,
  sidebarExpanded,
  setSidebarExpanded,
  navigate,
  canManageWorkspace,
  preview = false,
}: {
  view: string;
  sidebarExpanded: boolean;
  setSidebarExpanded: (expanded: boolean) => void;
  navigate: (view: string) => void;
  canManageWorkspace: boolean;
  preview?: boolean;
}) {
  return (
    <>
      {sidebarExpanded && (
        <button
          className="sidebar-backdrop"
          aria-label="Close navigation"
          onClick={() => setSidebarExpanded(false)}
        />
      )}
      <aside
        id="business-sidebar"
        className="sidebar flex flex-col"
        aria-label="Business sidebar"
      >
        <div className="sidebar-heading">
          <Tooltip
            content={
              sidebarExpanded ? "Collapse navigation" : "Expand navigation"
            }
            side="right"
          >
            <Button
              variant="ghost"
              size="icon-sm"
              className={`sidebar-toggle ${sidebarExpanded ? "expanded" : ""}`}
              aria-label={
                sidebarExpanded ? "Collapse navigation" : "Expand navigation"
              }
              aria-expanded={sidebarExpanded}
              aria-controls="business-sidebar"
              onClick={() => setSidebarExpanded(!sidebarExpanded)}
            >
              <PanelLeftOpen size={16} />
            </Button>
          </Tooltip>
        </div>
        <nav className="space-y-2" aria-label="Main navigation">
          {[
            ["inbox", "Team Inbox", InboxIcon],
            ["campaigns", "Campaigns", Megaphone],
            ["contacts", "Contacts", ContactRound],
            ["automation", "Automations", Workflow],
            ...(canManageWorkspace
              ? [["reports", "Reports", ChartNoAxesColumn]]
              : []),
          ].map(([id, label, Icon]) => (
            <Tooltip key={id as string} content={label as string} side="right">
              <Button
                variant={view === id ? "secondary" : "ghost"}
                className={`nav-item ${view === id ? "active" : ""}`}
                aria-current={view === id ? "page" : undefined}
                aria-label={
                  preview && id !== "inbox"
                    ? label + " (unavailable in preview)"
                    : (label as string)
                }
                disabled={preview && id !== "inbox"}
                onClick={() => navigate(id as string)}
              >
                {typeof Icon !== "string" && <Icon size={17} />}
                <span>{label as string}</span>
              </Button>
            </Tooltip>
          ))}
        </nav>
        <div className="sidebar-bottom mt-auto space-y-4">
          {canManageWorkspace && (
            <Tooltip content="Finish setting up your inbox" side="right">
              <Button
                variant="ghost"
                className="nav-item"
                aria-label="Finish setting up your inbox"
                disabled={preview}
                onClick={() => navigate("setup")}
              >
                <Check size={17} />
                <span>Finish setting up your inbox</span>
              </Button>
            </Tooltip>
          )}
          <Tooltip content="Workspace settings" side="right">
            <Button
              variant="ghost"
              className={`nav-item ${view === "settings" || view === "templates" ? "active" : ""}`}
              aria-label="Workspace settings"
              disabled={preview}
              aria-current={
                view === "settings" || view === "templates" ? "page" : undefined
              }
              onClick={() => navigate("settings")}
            >
              <Settings size={17} /> <span>Workspace settings</span>
            </Button>
          </Tooltip>
        </div>
      </aside>
    </>
  );
}
