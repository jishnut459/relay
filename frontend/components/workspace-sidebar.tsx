"use client";

import {
  navigationItems,
  unreadCount,
  type NavigationItem,
  type NavigationProps,
} from "@/components/navigation-items";
import { ScreenLink } from "@/components/screen-link";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";

/** The rail beside the page. Phones get MobileNavigation instead. */
export function WorkspaceSidebar({ unread = 0, ...props }: NavigationProps) {
  const link = (item: NavigationItem) => {
    const content = (
      <>
        <item.Icon />
        <span>{item.name}</span>
        {item.id === "inbox" && unread > 0 && (
          <b className="count-badge">{unreadCount(unread)}</b>
        )}
      </>
    );
    return (
      <Tooltip key={item.id} content={item.name} side="right">
        <Button
          asChild={!item.disabled}
          variant={item.current ? "secondary" : "ghost"}
          className={`nav-item ${item.current ? "active" : ""}`}
          aria-current={item.current ? "page" : undefined}
          aria-label={item.accessibleName}
          disabled={item.disabled || undefined}
        >
          {item.disabled ? (
            content
          ) : (
            <ScreenLink href={item.href}>{content}</ScreenLink>
          )}
        </Button>
      </Tooltip>
    );
  };
  const items = navigationItems(props);
  return (
    <aside className="sidebar flex flex-col" aria-label="Business sidebar">
      <nav className="space-y-2" aria-label="Main navigation">
        {items.filter((item) => item.id !== "settings").map(link)}
      </nav>
      <div className="mt-auto">
        {items.filter((item) => item.id === "settings").map(link)}
      </div>
    </aside>
  );
}
