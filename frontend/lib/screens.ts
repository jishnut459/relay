export const settingsSections = [
  ["business", "Business"],
  ["team", "Team"],
  ["whatsapp", "WhatsApp"],
] as const;
export type SettingsSection = (typeof settingsSections)[number][0];

export type Screen =
  | "inbox"
  | `inbox/${string}`
  | "campaigns"
  | "contacts"
  | "templates"
  | `templates/${string}`
  | "quick-replies"
  | "reports"
  | "users"
  | "setup"
  | `settings/${SettingsSection}`;

/** The address of a screen. A screen without its workspace is the entry page. */
export const screenPath = (
  workspace: string | number | undefined,
  screen: string,
) => (workspace ? `/w/${encodeURIComponent(workspace)}/${screen}` : "/");

/** A mistyped address can hold a broken escape. */
function decode(part: string) {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/**
 * Splits an address into its workspace, its screen, and the section or item
 * below it with what is being done to that.
 */
export function readPath(pathname: string) {
  const [, prefix, workspace = "", screen = "", item = "", action = ""] =
    pathname.split("/").map(decode);
  return prefix === "w"
    ? { workspace, screen, item, action }
    : { workspace: "", screen: "inbox", item: "", action: "" };
}

/** Screens that agents cannot open, even with the address. */
export const managerScreens = ["reports", "users", "setup"];
