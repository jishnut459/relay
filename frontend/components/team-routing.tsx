"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectItem } from "@/components/ui/select";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { InboxDialogContent } from "@/components/inbox-dialog";

type Mode = "disabled" | "team_queue" | "round_robin" | "least_open";
type Settings = {
  mode: Mode;
  include_admins: boolean;
  capacity: number;
  retain_assignee: boolean;
  timeout_seconds: number;
  no_agent_reply: string;
};
const modes: [Mode, string][] = [
  ["disabled", "Disabled"],
  ["team_queue", "Team queue"],
  ["round_robin", "Round robin"],
  ["least_open", "Least open chats"],
];
export function TeamRouting({
  url,
  team,
  onClose,
}: {
  url: string;
  team: string;
  onClose: (saved: boolean) => void;
}) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [request, setRequest] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api<Settings>(url)
      .then((result) => {
        if (active) setSettings(result);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [url, request]);

  const individual =
    settings?.mode === "round_robin" || settings?.mode === "least_open";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose(false);
      }}
    >
      <InboxDialogContent>
        <DialogHeader>
          <DialogTitle>Routing for {team}</DialogTitle>
          <DialogDescription>
            Choose where new and returning WhatsApp chats go when a message
            arrives.
          </DialogDescription>
        </DialogHeader>
        {!settings ? (
          error ? (
            <>
              <p role="alert" className="text-sm text-red-800">
                {error}
              </p>
              <Button
                variant="outline"
                onClick={() => {
                  setError("");
                  setRequest(request + 1);
                }}
              >
                Retry
              </Button>
            </>
          ) : (
            <p role="status">Loading routing settings…</p>
          )
        ) : (
          <form
            className="inbox-dialog-form"
            onSubmit={async (event) => {
              event.preventDefault();
              const body = {
                ...settings,
                timeout_seconds:
                  settings.mode === "round_robin"
                    ? settings.timeout_seconds
                    : 0,
              };
              setBusy(true);
              setError("");
              try {
                await api(url, "PUT", body);
                onClose(true);
              } catch (err) {
                setError(
                  err instanceof Error
                    ? err.message
                    : "Could not save routing settings",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            <div className="inbox-dialog-body space-y-4">
              <fieldset disabled={busy} className="space-y-4">
                <div className="grid justify-items-start gap-2">
                  <label htmlFor="routing-mode" className="text-sm font-medium">
                    Routing mode
                  </label>
                  <Select
                    id="routing-mode"
                    value={settings.mode}
                    disabled={busy}
                    onValueChange={(mode) =>
                      setSettings({ ...settings, mode: mode as Mode })
                    }
                  >
                    {modes.map(([value, label]) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </Select>
                </div>
                {settings.mode === "team_queue" && (
                  <p className="text-xs text-muted-foreground">
                    Queued chats are visible only to owners and admins until
                    they assign them.
                  </p>
                )}
                {individual && (
                  <>
                    {(
                      [
                        [
                          "include_admins",
                          "Include owners and admins who belong to this team",
                        ],
                        [
                          "retain_assignee",
                          "Retain eligible assignee when an inbound message reopens a chat",
                        ],
                      ] as const
                    ).map(([key, label]) => (
                      <label
                        key={key}
                        className="flex items-start gap-2 text-sm"
                      >
                        <input
                          className="mt-0.5 accent-primary"
                          type="checkbox"
                          checked={settings[key]}
                          onChange={(event) =>
                            setSettings({
                              ...settings,
                              [key]: event.target.checked,
                            })
                          }
                        />
                        {label}
                      </label>
                    ))}
                    <label className="block space-y-1.5 text-sm font-medium">
                      Open chat limit per teammate (0 for unlimited)
                      <Input
                        type="number"
                        min={0}
                        max={10000}
                        required
                        value={settings.capacity}
                        onChange={(event) =>
                          setSettings({
                            ...settings,
                            capacity: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                  </>
                )}
                {settings.mode === "round_robin" && (
                  <label className="block space-y-1.5 text-sm font-medium">
                    Handoff timeout in seconds (0 to turn off)
                    <Input
                      type="number"
                      min={0}
                      max={86400}
                      required
                      value={settings.timeout_seconds}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          timeout_seconds: Number(event.target.value),
                        })
                      }
                    />
                  </label>
                )}
                <label className="block space-y-1.5 text-sm font-medium">
                  No-agent reply (optional)
                  <Textarea
                    value={settings.no_agent_reply}
                    maxLength={4096}
                    onChange={(event) =>
                      setSettings({
                        ...settings,
                        no_agent_reply: event.target.value,
                      })
                    }
                  />
                </label>
              </fieldset>
              {error && (
                <p role="alert" className="text-sm text-red-800">
                  {error}
                </p>
              )}
            </div>
            <Button type="submit" disabled={busy}>
              {busy && <Spinner />}
              {busy ? "Saving…" : "Save routing"}
            </Button>
          </form>
        )}
      </InboxDialogContent>
    </Dialog>
  );
}
