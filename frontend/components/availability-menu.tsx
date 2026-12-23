"use client";

import { useState } from "react";
import { Moon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectItem } from "@/components/ui/select";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { InboxDialogContent } from "@/components/inbox-dialog";
import { DropdownMenu } from "@/components/ui/overlays";
import {
  clock12,
  describeStatus,
  inHours,
  nextShiftText,
  timeOptions,
} from "@/lib/availability";
import type { Member } from "@/lib/api";

export type AvailabilityChange = { available: boolean; until?: string };

const itemClass =
  "flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-accent data-[disabled]:opacity-50";

/** Status and the go online / offline actions inside the account menu. */
export function AvailabilityItems({
  member,
  timezone,
  busy,
  onChange,
  onChooseOffline,
}: {
  member: Member;
  timezone?: string;
  busy: boolean;
  onChange: (change: AvailabilityChange) => void;
  onChooseOffline: () => void;
}) {
  const status = describeStatus(member);
  return (
    <>
      <div className="px-3 py-2">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <i
            className={`h-2 w-2 rounded-full ${member.available ? "bg-emerald-500" : "bg-slate-400"}`}
          />
          {status.name}
        </p>
        {!member.available && (
          <p className="mt-1 pl-4 text-xs text-muted-foreground">
            {status.detail}
          </p>
        )}
      </div>
      {!member.offline && (
        <DropdownMenu.Item
          disabled={busy}
          onClick={onChooseOffline}
          className={itemClass}
        >
          <Moon size={16} />
          Go offline…
        </DropdownMenu.Item>
      )}
      {member.offline && inHours(member.work_hours, timezone) && (
        <DropdownMenu.Item
          disabled={busy}
          onClick={() => onChange({ available: true })}
          className={itemClass}
        >
          Go online
        </DropdownMenu.Item>
      )}
      <DropdownMenu.Separator className="my-1 h-px bg-border" />
    </>
  );
}

const cardClass =
  "block cursor-pointer rounded-xl border p-3 has-[:checked]:border-foreground has-[:checked]:ring-1 has-[:checked]:ring-foreground has-[:focus-visible]:outline-2";

// Local calendar days, so the picked time means what the person sees.
function upcomingDays(count: number) {
  const now = new Date();
  return Array.from({ length: count }, (_, i) => {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    return {
      value: [day.getFullYear(), day.getMonth() + 1, day.getDate()].join("-"),
      label: day.toLocaleDateString("en-GB", {
        weekday: "short",
        day: "numeric",
        month: "short",
      }),
    };
  });
}

function moment(day: string, minutes: string) {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date, 0, Number(minutes));
}

export function OfflineDialog({
  open,
  hours,
  timezone,
  busy,
  onClose,
  onChange,
}: {
  open: boolean;
  hours: Member["work_hours"] | undefined;
  timezone?: string;
  busy: boolean;
  onClose: () => void;
  onChange: (change: AvailabilityChange) => void;
}) {
  const [custom, setCustom] = useState(false);
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const nextShift = nextShiftText(hours, timezone);
  // Someone without shifts has to say when they will be back.
  const dated = custom || !nextShift;
  const until = day && time ? moment(day, time) : null;
  const ready = !dated || (!!until && until.getTime() > Date.now());
  function close() {
    setCustom(false);
    setDay("");
    setTime("");
    onClose();
  }
  const picker = (
    <div className="mt-3 flex gap-2">
      <Select
        className="flex-1"
        aria-label="Back on date"
        placeholder="Date"
        value={day}
        onValueChange={setDay}
      >
        {upcomingDays(60).map((d) => (
          <SelectItem key={d.value} value={d.value}>
            {d.label}
          </SelectItem>
        ))}
      </Select>
      <Select
        className="w-32"
        aria-label="Back at time"
        placeholder="Time"
        value={time}
        onValueChange={setTime}
      >
        {timeOptions(0)
          .filter((m) => !day || moment(day, String(m)).getTime() > Date.now())
          .map((m) => (
            <SelectItem key={m} value={String(m)}>
              {clock12(m)}
            </SelectItem>
          ))}
      </Select>
    </div>
  );
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <InboxDialogContent>
        <DialogHeader>
          <DialogTitle>Go offline</DialogTitle>
          <DialogDescription>
            No new chats. Your current chats stay with you.
          </DialogDescription>
        </DialogHeader>
        <form
          className="inbox-dialog-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!ready) return;
            onChange({
              available: false,
              until: dated ? until!.toISOString() : undefined,
            });
            close();
          }}
        >
          <fieldset className="inbox-dialog-body space-y-2 text-sm">
            <legend className="sr-only">Go offline until</legend>
            {nextShift ? (
              <>
                <label className={cardClass}>
                  <input
                    type="radio"
                    name="until"
                    className="sr-only"
                    aria-label="Until my next shift"
                    checked={!custom}
                    onChange={() => setCustom(false)}
                  />
                  <span className="block font-semibold">
                    Until my next shift
                  </span>
                  <span className="block font-normal text-muted-foreground">
                    Back {nextShift}
                  </span>
                </label>
                <div className={cardClass}>
                  <label className="block cursor-pointer">
                    <input
                      type="radio"
                      name="until"
                      className="sr-only"
                      aria-label="Until a date and time"
                      checked={custom}
                      onChange={() => setCustom(true)}
                    />
                    <span className="block font-semibold">
                      Until a date and time
                    </span>
                    <span className="block font-normal text-muted-foreground">
                      Choose when you are back
                    </span>
                  </label>
                  {custom && picker}
                </div>
              </>
            ) : (
              <div>
                <p className="font-semibold">When will you be back?</p>
                {picker}
              </div>
            )}
          </fieldset>
          <Button disabled={busy || !ready}>Go offline</Button>
        </form>
      </InboxDialogContent>
    </Dialog>
  );
}
