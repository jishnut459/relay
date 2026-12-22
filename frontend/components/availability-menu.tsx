"use client";

import { useState } from "react";
import { Moon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { InboxDialogContent } from "@/components/inbox-dialog";
import { DropdownMenu } from "@/components/ui/overlays";
import { describeHours, describeStatus, inHours } from "@/lib/availability";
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
      <div className="m-1 rounded-lg bg-muted/60 p-3">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <i
            className={`h-2 w-2 rounded-full ${member.available ? "bg-emerald-500" : "bg-slate-400"}`}
          />
          {status.name}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">{status.detail}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Your hours: {describeHours(member.work_hours)}
        </p>
      </div>
      {!member.offline && (
        <DropdownMenu.Item
          disabled={busy}
          onClick={onChooseOffline}
          className={itemClass}
        >
          <Moon size={16} />
          Go offline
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

export function OfflineDialog({
  open,
  scheduled,
  busy,
  onClose,
  onChange,
}: {
  open: boolean;
  scheduled: boolean;
  busy: boolean;
  onClose: () => void;
  onChange: (change: AvailabilityChange) => void;
}) {
  const [custom, setCustom] = useState(false);
  const [until, setUntil] = useState("");
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <InboxDialogContent>
        <DialogHeader>
          <DialogTitle>Go offline</DialogTitle>
          <DialogDescription>
            New chats go to your teammates. Your current chats stay with you.
          </DialogDescription>
        </DialogHeader>
        <form
          className="inbox-dialog-form"
          onSubmit={(e) => {
            e.preventDefault();
            onChange({
              available: false,
              until: custom ? new Date(until).toISOString() : undefined,
            });
            onClose();
          }}
        >
          <fieldset className="inbox-dialog-body space-y-3 text-sm">
            <legend className="sr-only">Go offline until</legend>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="until"
                className="accent-primary"
                checked={!custom}
                onChange={() => setCustom(false)}
              />
              {scheduled ? "My next shift" : "I go online again"}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="until"
                className="accent-primary"
                checked={custom}
                onChange={() => setCustom(true)}
              />
              A date and time
            </label>
            {custom && (
              <Input
                type="datetime-local"
                aria-label="Offline until"
                required
                value={until}
                onChange={(e) => setUntil(e.target.value)}
              />
            )}
          </fieldset>
          <Button disabled={busy}>Go offline</Button>
        </form>
      </InboxDialogContent>
    </Dialog>
  );
}
