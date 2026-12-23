"use client";

import { useState } from "react";
import { Select, SelectItem } from "@/components/ui/select";
import { clock12, timeOptions, type Window } from "@/lib/availability";

const days = [
  [1, "Mon"],
  [2, "Tue"],
  [3, "Wed"],
  [4, "Thu"],
  [5, "Fri"],
  [6, "Sat"],
  [0, "Sun"],
] as const;

function TimeSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (minutes: number) => void;
}) {
  return (
    <Select
      className="w-32"
      aria-label={label}
      value={String(value)}
      onValueChange={(next) => onChange(Number(next))}
    >
      {timeOptions(value).map((minutes) => (
        <SelectItem key={minutes} value={String(minutes)}>
          {clock12(minutes)}
        </SelectItem>
      ))}
    </Select>
  );
}

/** Days and one daily time range. `null` means always available. */
export function WorkingHours({
  value,
  onChange,
  label = "Working hours",
}: {
  value: Window[] | null;
  onChange: (value: Window[] | null) => void;
  label?: string;
}) {
  // Kept here so the times survive unticking every day.
  const [start, setStart] = useState(value?.[0]?.start ?? 540);
  const [end, setEnd] = useState(value?.[0]?.end ?? 1080);
  const open = value?.map((w) => w.day) ?? [];
  const set = (chosen: number[], from: number, to: number) =>
    onChange(chosen.map((day) => ({ day, start: from, end: to })));
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      {value !== null && (
        <>
          <div className="flex flex-wrap gap-1.5">
            {days.map(([day, name]) => (
              <label key={day} className="day-toggle">
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={open.includes(day)}
                  onChange={(e) =>
                    set(
                      e.target.checked
                        ? [...open, day]
                        : open.filter((d) => d !== day),
                      start,
                      end,
                    )
                  }
                />
                {name}
              </label>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <TimeSelect
              label={`${label}: start`}
              value={start}
              onChange={(from) => {
                setStart(from);
                set(open, from, end);
              }}
            />
            <span className="text-sm text-muted-foreground">to</span>
            <TimeSelect
              label={`${label}: end`}
              value={end}
              onChange={(to) => {
                setEnd(to);
                set(open, start, to);
              }}
            />
          </div>
        </>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="accent-primary"
          checked={value === null}
          onChange={(e) =>
            onChange(
              e.target.checked
                ? null
                : [1, 2, 3, 4, 5, 6].map((day) => ({ day, start, end })),
            )
          }
        />
        Always available
      </label>
    </fieldset>
  );
}
