"use client";

import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { api, type Team } from "@/lib/api";

type Window = { day: number; start: number; end: number };
type Routing = { working_hours: Window[] | null };

const days = [
  [1, "Monday"],
  [2, "Tuesday"],
  [3, "Wednesday"],
  [4, "Thursday"],
  [5, "Friday"],
  [6, "Saturday"],
  [0, "Sunday"],
] as const;

const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const minutesOf = (value: string) => {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
};

/** Working hours for the default team, asked during guided setup. */
export function useSetupHours(base: string, enabled: boolean) {
  const [url, setUrl] = useState("");
  const [routing, setRouting] = useState<Routing | null>(null);
  const [always, setAlways] = useState(false);
  const [open, setOpen] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("18:00");
  // Saved hours may be richer than this form, so only a change overwrites them.
  const [changed, setChanged] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    (async () => {
      const teams = await api<Team[]>(`${base}/teams`);
      const team = teams.find((item) => item.is_default);
      if (!team) return;
      const path = `${base}/teams/${team.id}/routing`;
      const saved = await api<Routing>(path);
      if (!current) return;
      setUrl(path);
      setRouting(saved);
      const first = saved.working_hours?.[0];
      if (first) {
        setOpen(saved.working_hours!.map((window) => window.day));
        setStart(clock(first.start));
        setEnd(clock(first.end));
      }
    })().catch(() => {
      // Setup continues without hours; Routing in User Management can set them.
    });
    return () => {
      current = false;
    };
  }, [base, enabled]);

  async function save() {
    if (!routing || (routing.working_hours && !changed)) return;
    const from = minutesOf(start);
    const to = minutesOf(end);
    if (!always && (!open.length || from >= to))
      throw new Error(
        "Choose at least one day, with closing time after opening.",
      );
    await api(url, "PUT", {
      ...routing,
      working_hours: always
        ? null
        : [...open].sort().map((day) => ({ day, start: from, end: to })),
    });
  }

  function change(apply: () => void) {
    setChanged(true);
    apply();
  }

  const fields = routing && (
    <fieldset className="space-y-3">
      <legend className="mb-1">Working hours</legend>
      <p className="text-sm text-muted-foreground">
        New chats are shared between your team during these hours.
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="accent-primary"
          checked={always}
          onChange={(e) => change(() => setAlways(e.target.checked))}
        />
        Open all the time
      </label>
      {!always && (
        <>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {days.map(([day, label]) => (
              <label key={day} className="flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={open.includes(day)}
                  onChange={(e) =>
                    change(() =>
                      setOpen((current) =>
                        e.target.checked
                          ? [...current, day]
                          : current.filter((item) => item !== day),
                      ),
                    )
                  }
                />
                {label}
              </label>
            ))}
          </div>
          <div className="flex flex-wrap gap-3">
            <label className="grid gap-1 text-sm">
              Opens at
              <Input
                type="time"
                required
                value={start}
                onChange={(e) => change(() => setStart(e.target.value))}
              />
            </label>
            <label className="grid gap-1 text-sm">
              Closes at
              <Input
                type="time"
                required
                value={end}
                onChange={(e) => change(() => setEnd(e.target.value))}
              />
            </label>
          </div>
        </>
      )}
    </fieldset>
  );

  return { fields, save };
}
