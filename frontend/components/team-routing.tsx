"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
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
type Window = { day: number; start: number; end: number };
type Settings = {
  mode: Mode;
  include_admins: boolean;
  skip_away: boolean;
  capacity: number;
  retain_assignee: boolean;
  timeout_seconds: number;
  working_hours: Window[] | null;
  no_agent_reply: string;
};
type WindowDraft = { day: number; start: string; end: string };
type Draft = Omit<Settings, "working_hours"> & {
  working_hours: WindowDraft[] | null;
};
const defaultWindow = { day: 1, start: "09:00", end: "17:00" };

const days = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const modes: [Mode, string][] = [
  ["disabled", "Disabled"],
  ["team_queue", "Team queue"],
  ["round_robin", "Round robin"],
  ["least_open", "Least open chats"],
];
const displayTime = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const timePattern = "(?:[01][0-9]|2[0-3]):[0-5][0-9]";
function parseTime(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

export function TeamRouting({
  url,
  team,
  timezone,
  onClose,
}: {
  url: string;
  team: string;
  timezone?: string;
  onClose: (saved: boolean) => void;
}) {
  const [settings, setSettings] = useState<Draft | null>(null);
  const [request, setRequest] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api<Settings>(url)
      .then((result) => {
        if (active)
          setSettings({
            ...result,
            working_hours:
              result.working_hours?.map(({ day, start, end }) => ({
                day,
                start: displayTime(start),
                end: displayTime(end),
              })) ?? null,
          });
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [url, request]);

  function updateWindow(index: number, change: Partial<WindowDraft>) {
    setSettings((current) =>
      current?.working_hours
        ? {
            ...current,
            working_hours: current.working_hours.map((row, i) =>
              i === index ? { ...row, ...change } : row,
            ),
          }
        : current,
    );
  }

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
                working_hours:
                  settings.working_hours?.map(({ day, start, end }) => ({
                    day,
                    start: parseTime(start),
                    end: parseTime(end),
                  })) ?? null,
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
                {individual && (
                  <>
                    {(
                      [
                        ["skip_away", "Skip away teammates"],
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
                <label className="flex items-start gap-2 text-sm">
                  <input
                    className="mt-0.5 accent-primary"
                    type="checkbox"
                    checked={settings.working_hours !== null}
                    onChange={(event) =>
                      setSettings({
                        ...settings,
                        working_hours: event.target.checked
                          ? [defaultWindow]
                          : null,
                      })
                    }
                  />
                  Restrict to working hours ({timezone || "UTC"})
                </label>
                {settings.working_hours !== null && (
                  <fieldset className="space-y-2">
                    <legend className="text-xs text-muted-foreground">
                      Use 24-hour time. For overnight shifts, end at 24:00 and
                      add a window on the next day.
                    </legend>
                    {settings.working_hours.map((window, index) => (
                      <div
                        key={index}
                        className="grid grid-cols-2 items-center gap-2 sm:grid-cols-[1.5fr_1fr_1fr_auto]"
                      >
                        <select
                          aria-label={`Day for window ${index + 1}`}
                          value={window.day}
                          className="min-w-0 rounded-md border bg-background px-1 py-2 text-sm"
                          onChange={(event) =>
                            updateWindow(index, {
                              day: Number(event.target.value),
                            })
                          }
                        >
                          {days.map((day, i) => (
                            <option key={day} value={i}>
                              {day}
                            </option>
                          ))}
                        </select>
                        <Input
                          aria-label={`Start time for window ${index + 1}`}
                          required
                          pattern={timePattern}
                          value={window.start}
                          onChange={(event) =>
                            updateWindow(index, { start: event.target.value })
                          }
                        />
                        <Input
                          aria-label={`End time for window ${index + 1}`}
                          required
                          pattern={`${timePattern}|24:00`}
                          value={window.end}
                          onChange={(event) =>
                            updateWindow(index, { end: event.target.value })
                          }
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Remove window ${index + 1}`}
                          onClick={() => {
                            setSettings({
                              ...settings,
                              working_hours: settings.working_hours!.filter(
                                (_, i) => i !== index,
                              ),
                            });
                          }}
                        >
                          Remove
                        </Button>
                      </div>
                    ))}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={settings.working_hours.length >= 42}
                      onClick={() =>
                        setSettings({
                          ...settings,
                          working_hours: [
                            ...settings.working_hours!,
                            defaultWindow,
                          ],
                        })
                      }
                    >
                      Add hours
                    </Button>
                  </fieldset>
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
              {busy ? "Saving…" : "Save routing"}
            </Button>
          </form>
        )}
      </InboxDialogContent>
    </Dialog>
  );
}
