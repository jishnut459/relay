"use client";

import {
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type ReactNode,
} from "react";
import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

/** One grey shape in place of a word, a picture or a number. */
export function Bone({ className }: { className?: string }) {
  return <span className={cn("bone block h-3 rounded-md", className)} />;
}

/** Matches the wait in .skeleton. */
const wait = 200;
/** When a skeleton that people could see last went away. */
let lastSeen = -Infinity;

/**
 * Shapes that stand where content will appear. They wait a moment, so a fast
 * load shows nothing, unless they take over from a skeleton already on screen.
 */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  const element = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const start = performance.now();
    const follows = start - lastSeen < 100;
    if (follows) element.current!.dataset.now = "";
    return () => {
      const end = performance.now();
      if (follows || end - start >= wait) lastSeen = end;
    };
  }, []);
  return (
    <div
      ref={element}
      aria-hidden="true"
      className={cn("skeleton", className)}
      {...props}
    />
  );
}

/** A skeleton with the words that screen readers hear for it. */
export function Loading({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <>
      <p role="status" className="sr-only">
        {label}
      </p>
      <Skeleton className={className}>{children}</Skeleton>
    </>
  );
}

/** Stands beside the words of a button that is at work. */
export function Spinner() {
  return (
    <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" />
  );
}
