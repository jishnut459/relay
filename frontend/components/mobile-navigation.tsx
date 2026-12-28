"use client";

import { Ellipsis } from "lucide-react";
import { useId, useState, type AriaAttributes, type ReactNode } from "react";
import {
  navigationItems,
  unreadCount,
  type NavigationProps,
} from "@/components/navigation-items";
import { ScreenLink } from "@/components/screen-link";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

/** A page of the bar or its sheet. The preview cannot open most of them. */
function BarLink({
  disabled,
  href,
  onClick,
  ...props
}: AriaAttributes & {
  disabled: boolean;
  href: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  return disabled ? (
    <button type="button" disabled {...props} />
  ) : (
    <ScreenLink href={href} onClick={onClick} {...props} />
  );
}

const barPages = ["inbox", "contacts", "automation"];

/** The bar at the bottom of a phone, with the remaining pages under More. */
export function MobileNavigation({ unread = 0, ...props }: NavigationProps) {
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
            <BarLink
              key={item.id}
              href={item.href}
              aria-current={item.current ? "page" : undefined}
              aria-label={item.accessibleName}
              aria-describedby={showUnread ? unreadId : undefined}
              disabled={item.disabled}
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
            </BarLink>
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
              <BarLink
                key={item.id}
                href={item.href}
                aria-current={item.current ? "page" : undefined}
                aria-label={item.accessibleName}
                disabled={item.disabled}
                onClick={() => setMoreOpen(false)}
              >
                <item.Icon aria-hidden="true" />
                {item.phoneLabel}
              </BarLink>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </nav>
  );
}
