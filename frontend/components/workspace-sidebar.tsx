"use client";

import {
  ChartNoAxesColumn,
  ContactRound,
  MessagesSquare,
  Megaphone,
  PanelLeftOpen,
  Settings,
  Workflow,
} from "lucide-react";
import { Fragment } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";

export function WorkspaceSidebar({
  view,
  sidebarExpanded,
  setSidebarExpanded,
  navigate,
  canManageWorkspace,
  preview = false,
  unread = 0,
}: {
  view: string;
  sidebarExpanded: boolean;
  setSidebarExpanded: (expanded: boolean) => void;
  navigate: (view: string) => void;
  canManageWorkspace: boolean;
  preview?: boolean;
  unread?: number;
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
            ["inbox", "Team Inbox", MessagesSquare],
            ["campaigns", "Campaigns", Megaphone],
            ["contacts", "Contacts", ContactRound],
            ["automation", "Automations", Workflow],
            ...(canManageWorkspace
              ? [["reports", "Reports", ChartNoAxesColumn]]
              : []),
          ].map(([id, label, Icon]) => {
            const automation = id === "automation";
            const current =
              view === id ||
              (automation &&
                (view === "quick-replies" || view === "templates"));
            return (
              <Fragment key={id as string}>
                <Tooltip content={label as string} side="right">
                  <Button
                    variant={current ? "secondary" : "ghost"}
                    className={`nav-item relative ${current ? "active" : ""}`}
                    aria-current={current ? "page" : undefined}
                    aria-label={
                      preview && id !== "inbox"
                        ? label + " (unavailable in preview)"
                        : (label as string)
                    }
                    disabled={preview && id !== "inbox"}
                    onClick={() =>
                      navigate(
                        automation && canManageWorkspace
                          ? "quick-replies"
                          : (id as string),
                      )
                    }
                  >
                    {typeof Icon !== "string" && <Icon size={17} />}
                    <span>{label as string}</span>
                    {id === "inbox" && unread > 0 && (
                      <b className="count-badge">
                        {unread > 99 ? "99+" : unread}
                      </b>
                    )}
                  </Button>
                </Tooltip>
              </Fragment>
            );
          })}
        </nav>
        <div className="sidebar-bottom mt-auto space-y-4">
          <Tooltip content="Workspace settings" side="right">
            <Button
              variant="ghost"
              className={`nav-item ${view === "settings" ? "active" : ""}`}
              aria-label="Workspace settings"
              disabled={preview}
              aria-current={view === "settings" ? "page" : undefined}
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
