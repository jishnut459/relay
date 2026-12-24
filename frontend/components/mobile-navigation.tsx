"use client";

import { Ellipsis } from "lucide-react";
import { useId, useState } from "react";
import {
  navigationItems,
  unreadCount,
  type NavigationProps,
} from "@/components/navigation-items";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const barPages = ["inbox", "contacts", "automation"];

/** The bar at the bottom of a phone, with the remaining pages under More. */
export function MobileNavigation({
  navigate,
  unread = 0,
  ...props
}: NavigationProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const unreadId = useId();
  const items = navigationItems(props);
  const morePages = items.filter((item) => !barPages.includes(item.id));
  return (
    <nav className="bottom-bar" aria-label="Main navigation">
      {items
        .filter((item) => barPages.includes(item.id))
        .map((item) => {
          const showUnread = item.id === "inbox" && unread > 0;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={item.current ? "page" : undefined}
              aria-label={item.accessibleName}
              aria-describedby={showUnread ? unreadId : undefined}
              disabled={item.disabled}
              onClick={() => navigate(item.opens)}
            >
              <span className="bottom-bar-icon">
                <item.Icon aria-hidden="true" />
                {showUnread && (
                  <b
                    id={unreadId}
                    className="count-badge"
                    role="img"
                    aria-label={`${unread} unread ${unread === 1 ? "message" : "messages"}`}
                  >
                    {unreadCount(unread)}
                  </b>
                )}
              </span>
              {item.phoneLabel}
            </button>
          );
        })}
      <Dialog open={moreOpen} onOpenChange={setMoreOpen}>
        <DialogTrigger
          aria-current={
            morePages.some((item) => item.current) ? "page" : undefined
          }
        >
          <span className="bottom-bar-icon">
            <Ellipsis aria-hidden="true" />
          </span>
          More
        </DialogTrigger>
        <DialogContent side="bottom" className="more-sheet">
          <DialogHeader>
            <DialogTitle>More</DialogTitle>
          </DialogHeader>
          <div>
            {morePages.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={item.current ? "page" : undefined}
                aria-label={item.accessibleName}
                disabled={item.disabled}
                onClick={() => {
                  setMoreOpen(false);
                  navigate(item.opens);
                }}
              >
                <item.Icon aria-hidden="true" />
                {item.phoneLabel}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </nav>
  );
}
