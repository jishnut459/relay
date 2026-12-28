import {
  ChartNoAxesColumn,
  ContactRound,
  Megaphone,
  MessagesSquare,
  Settings,
  Workflow,
} from "lucide-react";
import type { Screen } from "@/lib/screens";

export type NavigationProps = {
  view: string;
  /** The address of a screen. */
  pathTo: (screen: Screen) => string;
  canManageWorkspace: boolean;
  preview?: boolean;
  unread?: number;
};

/** The pages this person can open, in order, for the rail and the phone bar. */
export function navigationItems({
  view,
  pathTo,
  canManageWorkspace,
  preview = false,
}: Pick<
  NavigationProps,
  "view" | "pathTo" | "canManageWorkspace" | "preview"
>) {
  return [
    {
      id: "inbox",
      name: "Team Inbox",
      phoneLabel: "Inbox",
      Icon: MessagesSquare,
    },
    { id: "campaigns", name: "Campaigns", Icon: Megaphone },
    { id: "contacts", name: "Contacts", Icon: ContactRound },
    {
      id: "automation",
      name: "Automations",
      Icon: Workflow,
      opens: "templates",
      views: ["quick-replies", "templates"],
    },
    ...(canManageWorkspace
      ? [{ id: "reports", name: "Reports", Icon: ChartNoAxesColumn }]
      : []),
    {
      id: "settings",
      name: "Workspace settings",
      phoneLabel: "Settings",
      Icon: Settings,
      opens: "settings/business",
    },
  ].map(({ id, name, Icon, phoneLabel = name, opens = id, views = [id] }) => ({
    id,
    name,
    phoneLabel,
    Icon,
    href: pathTo(opens as Screen),
    current: views.includes(view),
    disabled: preview && id !== "inbox",
    accessibleName:
      preview && id !== "inbox" ? `${name} (unavailable in preview)` : name,
  }));
}

export type NavigationItem = ReturnType<typeof navigationItems>[number];

export const unreadCount = (unread: number) =>
  unread > 99 ? "99+" : String(unread);
