export type ZoneOption = { value: string; label: string };

// Browsers still list some zones under their former city names.
const cityNames: Record<string, string> = {
  "Asia/Calcutta": "Kolkata",
  "Asia/Katmandu": "Kathmandu",
  "Asia/Rangoon": "Yangon",
  "Asia/Saigon": "Ho Chi Minh City",
  "Europe/Kiev": "Kyiv",
};

export function defaultZone(saved?: string, browser?: string) {
  if (saved) return saved;
  return browser && browser !== "Etc/Unknown" ? browser : "UTC";
}

function offset(zone: string) {
  try {
    const name = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      timeZoneName: "longOffset",
    })
      .formatToParts()
      .find((part) => part.type === "timeZoneName")?.value;
    return name === "GMT" ? "UTC+00:00" : (name?.replace("GMT", "UTC") ?? "");
  } catch {
    return "";
  }
}

/** Every supported zone, plus UTC and the current value, without rewriting it. */
export function zoneOptions(current: string, supported: string[]) {
  return [...new Set([...supported, "UTC", current])].map(
    (value): ZoneOption => {
      const city =
        cityNames[value] ?? value.split("/").pop()!.replaceAll("_", " ");
      const shift = offset(value);
      return {
        value,
        label: `${city}${shift && ` (${shift})`}${city === value ? "" : ` · ${value}`}`,
      };
    },
  );
}
