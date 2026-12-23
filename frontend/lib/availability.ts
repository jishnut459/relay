export type Window = { day: number; start: number; end: number };

const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Monday to Saturday, 09:00 to 18:00. */
export function defaultHours(): Window[] {
  return [1, 2, 3, 4, 5, 6].map((day) => ({ day, start: 540, end: 1080 }));
}

export const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export const clock12 = (minutes: number) =>
  `${Math.floor(minutes / 60) % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${minutes < 720 ? "AM" : "PM"}`;

/** Every half hour of the day, plus a saved time that falls between them. */
export function timeOptions(current: number): number[] {
  const halves = Array.from({ length: 48 }, (_, i) => i * 30);
  return halves.includes(current)
    ? halves
    : [...halves, current].sort((a, b) => a - b);
}

export function describeHours(hours: Window[] | null | undefined): string {
  if (!hours?.length) return "Always available";
  // Weeks start on Monday here, so Sunday sorts last.
  const days = hours.map((w) => w.day || 7).sort((a, b) => a - b);
  const unbroken = days.length > 2 && days.every((d, i) => d === days[0] + i);
  const name = (d: number) => dayNames[d % 7];
  return `${
    unbroken
      ? `${name(days[0])} to ${name(days[days.length - 1])}`
      : days.map(name).join(", ")
  }, ${clock(hours[0].start)} to ${clock(hours[0].end)}`;
}

export function describeStatus(member: {
  available: boolean;
  offline: boolean;
  offline_until: string | null;
}): { name: "Online" | "Offline"; detail: string } {
  if (member.available) return { name: "Online", detail: "Taking new chats" };
  if (!member.offline)
    return { name: "Offline", detail: "Outside working hours" };
  if (!member.offline_until)
    return { name: "Offline", detail: "Until you go online" };
  const until = new Date(member.offline_until).toLocaleString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  return { name: "Offline", detail: `Until ${until}` };
}

/** Whether the schedule is open now, in the workspace timezone. */
export function inHours(
  hours: Window[] | null | undefined,
  timezone: string | undefined,
  now = new Date(),
): boolean {
  if (!hours) return true;
  const read = (timeZone: string) =>
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = read(timezone || "UTC");
  } catch {
    parts = read("UTC");
  }
  const value = (type: string) => parts.find((p) => p.type === type)!.value;
  const day = dayNames.indexOf(value("weekday"));
  const minute = Number(value("hour")) * 60 + Number(value("minute"));
  return hours.some(
    (w) => w.day === day && w.start <= minute && minute < w.end,
  );
}
