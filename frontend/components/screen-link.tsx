"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, type ComponentProps } from "react";
import { closePage, leavePage, stayOnPage } from "@/components/use-back-layer";

/** Opens another screen. Use this, not the router: it works with open sheets. */
export function useNavigate() {
  const router = useRouter();
  return useCallback(
    (href: string, { replace = false } = {}) => {
      if (href === location.pathname) return;
      leavePage(() =>
        router[replace ? "replace" : "push"](href, { scroll: false }),
      );
    },
    [router],
  );
}

/** Changes the address without asking the server, as the layout stays. */
function write(method: "pushState" | "replaceState", href: string, state = {}) {
  if (href === location.pathname) return stayOnPage();
  history[method](state, "", href);
}

/**
 * Opens an item on the screen that shows already, such as a chat. Pass `parent`
 * when closing the item should return to what shows now.
 */
export const openItem = (href: string, { parent = false } = {}) =>
  leavePage(() =>
    write("pushState", href, parent ? { relayParent: true } : {}),
  );

/** Shows another item in place of the open one. */
export const replaceItem = (href: string) =>
  leavePage(() => {
    const { relayDepth, relayParent } = history.state ?? {};
    write("replaceState", href, {
      ...(relayDepth && { relayDepth }),
      ...(relayParent && { relayParent }),
    });
  });

/** Closes the open item. Its screen is at `href`. */
export const closeItem = (href: string) =>
  closePage(() => write("replaceState", href));

/** A link to another screen of the workspace. */
export function ScreenLink({
  href,
  ...props
}: Omit<ComponentProps<typeof Link>, "href" | "onNavigate"> & {
  href: string;
}) {
  const navigate = useNavigate();
  return (
    <Link
      {...props}
      href={href}
      prefetch
      scroll={false}
      onNavigate={(event) => {
        event.preventDefault();
        navigate(href);
      }}
    />
  );
}
