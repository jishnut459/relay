"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, type ComponentProps } from "react";
import { leavePage } from "@/components/use-back-layer";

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
