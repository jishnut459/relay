"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { InboxDialogContent } from "@/components/inbox-dialog";
import type { Run } from "@/components/relay-context";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { sessionSignal } from "@/lib/session";

export function FakeMessage({
  base,
  run,
  busy,
  guided = false,
}: {
  base: string;
  run: Run;
  busy: boolean;
  guided?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        setError("");
      }}
    >
      <Tooltip content="Simulate message" side="bottom" disabled={open}>
        <DialogTrigger
          render={
            <Button
              variant={guided ? "default" : "outline"}
              size={guided ? "default" : "icon-sm"}
              aria-label="Simulate message"
            >
              <Plus size={15} />
              {guided && "Simulate message"}
            </Button>
          }
        />
      </Tooltip>
      <InboxDialogContent>
        <DialogHeader>
          <DialogTitle>A message from your customer</DialogTitle>
          <DialogDescription>
            Try the complete inbox journey with simulated WhatsApp.
          </DialogDescription>
        </DialogHeader>
        <form
          className="inbox-dialog-form"
          onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            setError("");
            run(async () => {
              try {
                let mediaID = "";
                const file = d.get("attachment");
                if (file instanceof File && file.size > 0) {
                  const uploaded = await fetch(`/api/v1${base}/media`, {
                    method: "POST",
                    headers: { "Content-Type": file.type, "X-CSRF": "1" },
                    body: file,
                    signal: sessionSignal,
                  });
                  if (!uploaded.ok)
                    throw new Error((await uploaded.json()).detail);
                  mediaID = (await uploaded.json()).id;
                }
                await api(`${base}/fake/inbound`, "POST", {
                  id: crypto.randomUUID(),
                  name: d.get("name"),
                  phone: d.get("phone"),
                  body: d.get("body"),
                  media_id: mediaID,
                });
                setOpen(false);
              } catch (e) {
                setError(
                  e instanceof Error
                    ? e.message
                    : "Could not receive the simulated message. Try again.",
                );
              }
            });
          }}
        >
          <div className="inbox-dialog-body space-y-4">
            <label className="block space-y-2">
              Customer name
              <Input
                name="name"
                defaultValue="Aarav Sharma"
                required
                maxLength={120}
              />
            </label>
            <label className="block space-y-2">
              Phone number
              <Input
                name="phone"
                defaultValue="919876543210"
                pattern="[0-9]+"
                required
                maxLength={40}
              />
            </label>
            <label className="block space-y-2">
              Message
              <Textarea
                name="body"
                aria-label="Message"
                defaultValue="Hi! I’d like to know more about your services."
                required
                maxLength={4096}
              />
            </label>
            <label className="block space-y-2">
              Customer attachment (optional)
              <Input
                name="attachment"
                type="file"
                accept="image/png,image/jpeg,application/pdf"
                disabled={busy}
              />
              <span className="text-xs text-muted-foreground">
                PNG, JPEG or PDF, up to 5 MiB.
              </span>
            </label>
          </div>
          {error && (
            <p role="alert" className="text-sm text-red-800">
              {error}
            </p>
          )}
          <Button disabled={busy}>
            {busy && <Spinner />}
            {busy ? "Receiving…" : "Receive message"}
          </Button>
        </form>
      </InboxDialogContent>
    </Dialog>
  );
}
