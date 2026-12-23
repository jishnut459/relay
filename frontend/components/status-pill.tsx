import type { ReactNode } from "react";
import { Check } from "lucide-react";

/** Says in words whether a section is done; green with a tick when it is. */
export function StatusPill({
  done,
  children,
}: {
  done: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={`ml-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold ${
        done ? "bg-green-100 text-green-800" : "bg-muted text-muted-foreground"
      }`}
    >
      {done && <Check size={15} strokeWidth={3} aria-hidden="true" />}
      {children}
    </span>
  );
}
