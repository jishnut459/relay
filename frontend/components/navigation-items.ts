import {
  ChartNoAxesColumn,
  ContactRound,
  Megaphone,
  MessagesSquare,
  Settings,
  Workflow,
} from "lucide-react";

export type NavigationProps = {
  view: string;
  navigate: (view: string) => void;
  canManageWorkspace: boolean;
  preview?: boolean;
  unread?: number;
};

/** The pages this person can open, in order, for the rail and the phone bar. */
export function navigationItems({
  view,
  canManageWorkspace,
  preview = false,
}: Pick<NavigationProps, "view" | "canManageWorkspace" | "preview">) {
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
      opens: canManageWorkspace ? "templates" : "automation",
      views: ["automation", "quick-replies", "templates"],
    },
    ...(canManageWorkspace
      ? [{ id: "reports", name: "Reports", Icon: ChartNoAxesColumn }]
      : []),
    {
      id: "settings",
      name: "Workspace settings",
      phoneLabel: "Settings",
      Icon: Settings,
    },
  ].map(({ id, name, Icon, phoneLabel = name, opens = id, views = [id] }) => ({
    id,
    name,
    phoneLabel,
    Icon,
    opens,
    current: views.includes(view),
    disabled: preview && id !== "inbox",
    accessibleName:
      preview && id !== "inbox" ? `${name} (unavailable in preview)` : name,
  }));
}

export type NavigationItem = ReturnType<typeof navigationItems>[number];

export const unreadCount = (unread: number) =>
  unread > 99 ? "99+" : String(unread);
