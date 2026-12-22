"use client";

import { useMemo, useState } from "react";
import { Combobox } from "@base-ui/react/combobox";
import { Check, ChevronDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { defaultZone, zoneOptions, type ZoneOption } from "@/lib/timezones";

export function TimezoneSelect({
  id,
  name,
  saved,
  disabled,
}: {
  id: string;
  name: string;
  saved?: string;
  disabled?: boolean;
}) {
  const [zone, setZone] = useState(() =>
    defaultZone(saved, Intl.DateTimeFormat().resolvedOptions().timeZone),
  );
  const options = useMemo(
    () => zoneOptions(zone, Intl.supportedValuesOf?.("timeZone") ?? []),
    [zone],
  );
  const selected = options.find((option) => option.value === zone)!;
  return (
    <Combobox.Root
      items={options}
      name={name}
      value={selected}
      disabled={disabled}
      // Clearing the search text must not clear the saved choice.
      onValueChange={(next) => next && setZone(next.value)}
    >
      <div className="relative">
        <Combobox.Input
          id={id}
          render={<Input className="pr-9" />}
          onFocus={(event) => event.currentTarget.select()}
        />
        <Combobox.Trigger
          aria-label="Show timezones"
          className="absolute inset-y-0 right-0 flex w-9 items-center justify-center disabled:opacity-50"
        >
          <ChevronDown className="size-4 text-muted-foreground" />
        </Combobox.Trigger>
      </div>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={6} className="z-60">
          <Combobox.Popup className="w-[var(--anchor-width)] max-w-[calc(100vw-2rem)] max-h-[min(20rem,var(--available-height))] overflow-y-auto rounded-lg border bg-white p-1 text-foreground shadow-lg">
            <Combobox.Empty className="px-3 py-2 text-sm text-muted-foreground empty:hidden">
              No matching timezone
            </Combobox.Empty>
            <Combobox.List>
              {(option: ZoneOption) => (
                <Combobox.Item
                  key={option.value}
                  value={option}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-3 py-2 text-sm data-[highlighted]:bg-accent max-md:min-h-11"
                >
                  {option.label}
                  <Combobox.ItemIndicator>
                    <Check className="size-4" />
                  </Combobox.ItemIndicator>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
