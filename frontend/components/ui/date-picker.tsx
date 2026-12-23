"use client";

import { useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { dayKey, keyDate, monthGrid } from "@/lib/calendar";
import { cn } from "@/lib/utils";

const format = (day: Date, options: Intl.DateTimeFormatOptions) =>
  day.toLocaleDateString("en-GB", options);

/** A date field that opens a month calendar. Days before today are disabled. */
export function DatePicker({
  value,
  onChange,
  label,
  className,
}: {
  /** YYYY-MM-DD, or empty. */
  value: string;
  onChange: (value: string) => void;
  label: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(() => new Date());
  const today = dayKey(new Date());
  const year = shown.getFullYear();
  const month = shown.getMonth();
  const { blanks, days } = monthGrid(year, month);
  const text = value
    ? format(keyDate(value), {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "";
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        // Reopen on the picked month.
        if (next) setShown(value ? keyDate(value) : new Date());
        setOpen(next);
      }}
    >
      <Popover.Trigger
        render={
          <button
            type="button"
            aria-label={text ? `${label}: ${text}` : label}
            className={cn(
              "inline-flex h-10 min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-white px-3 text-sm shadow-xs hover:bg-accent/40 max-md:min-h-11",
              className,
            )}
          >
            <span className={cn("truncate", !text && "text-muted-foreground")}>
              {text || "Date"}
            </span>
            <Calendar className="size-4 shrink-0 text-muted-foreground" />
          </button>
        }
      />
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align="start" className="z-60">
          <Popover.Popup
            data-slot="calendar"
            aria-label="Choose a date"
            className="w-68 rounded-xl border bg-white p-3 shadow-lg"
          >
            <div className="mb-2 flex items-center justify-between">
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="Previous month"
                disabled={dayKey(new Date(year, month, 1)) <= today}
                onClick={() => setShown(new Date(year, month - 1, 1))}
              >
                <ChevronLeft />
              </Button>
              <p className="text-sm font-semibold" aria-live="polite">
                {format(shown, { month: "long", year: "numeric" })}
              </p>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="Next month"
                onClick={() => setShown(new Date(year, month + 1, 1))}
              >
                <ChevronRight />
              </Button>
            </div>
            <div className="grid grid-cols-7 gap-0.5 text-center">
              {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((name) => (
                <span
                  key={name}
                  aria-hidden="true"
                  className="text-xs text-muted-foreground"
                >
                  {name}
                </span>
              ))}
              {Array.from({ length: blanks }, (_, i) => (
                <span key={`blank-${i}`} />
              ))}
              {days.map((day) => {
                const key = dayKey(day);
                return (
                  <button
                    key={key}
                    type="button"
                    data-day={key}
                    aria-label={format(day, {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                    })}
                    aria-pressed={key === value}
                    aria-current={key === today ? "date" : undefined}
                    disabled={key < today}
                    onClick={() => {
                      onChange(key);
                      setOpen(false);
                    }}
                    className="h-9 cursor-pointer rounded-lg text-sm hover:bg-accent disabled:cursor-default disabled:text-neutral-300 disabled:hover:bg-transparent aria-[current=date]:bg-muted aria-[current=date]:font-semibold aria-pressed:bg-foreground aria-pressed:font-semibold aria-pressed:text-white"
                  >
                    {day.getDate()}
                  </button>
                );
              })}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
