import type { ReactNode } from "react";

/** One setting: what it is on the left, its controls filling the rest. */
export function SettingsRow({
  title,
  hint,
  children,
}: {
  title: ReactNode;
  hint: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-2 border-t pt-5 pb-1 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:gap-8">
      <div>
        <p className="font-semibold">{title}</p>
        <p className="mt-1 text-sm text-muted-foreground">{hint}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
