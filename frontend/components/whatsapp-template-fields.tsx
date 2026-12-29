import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** What a control needs so that its label, hint and errors belong to it. */
export type FieldProps = {
  id: string;
  "aria-label"?: string;
  "aria-invalid": boolean;
  "aria-describedby": string;
};

export function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="space-y-4 rounded-xl border bg-card p-4 md:p-5"
    >
      <div className="space-y-1">
        <h2 className="font-semibold">{title}</h2>
        {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

const star = (
  <span aria-hidden="true" className="text-destructive">
    {" "}
    *
  </span>
);

export const RequiredNote = () => (
  <p className="text-sm text-muted-foreground">{star} Required</p>
);

/** A labelled control, with what is wrong right below it. */
export function Field({
  label,
  visibleLabel = label,
  required,
  length,
  limit,
  errors = [],
  hint,
  className,
  children,
}: {
  label: string;
  visibleLabel?: ReactNode;
  required?: boolean;
  /** Shows how much of the limit is used. */
  length?: number;
  limit?: number;
  errors?: string[];
  hint?: ReactNode;
  className?: string;
  children: (props: FieldProps) => ReactNode;
}) {
  const id = useId();
  return (
    <div className={cn("min-w-0 space-y-1.5 text-sm", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <span>
          <label htmlFor={id} className="font-medium">
            {visibleLabel}
          </label>
          {required ? (
            star
          ) : (
            <span className="text-muted-foreground"> · Optional</span>
          )}
        </span>
        {limit && (
          <span
            className={cn(
              "text-xs text-muted-foreground",
              length! > limit && "font-medium text-destructive",
            )}
          >
            {length}/{limit}
          </span>
        )}
      </div>
      {children({
        id,
        "aria-label": label === visibleLabel ? undefined : label,
        "aria-invalid": errors.length > 0,
        "aria-describedby": `${id}-note`,
      })}
      <div id={`${id}-note`} className="space-y-1">
        {errors.map((error) => (
          <p key={error} className="text-destructive">
            {error}
          </p>
        ))}
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}
