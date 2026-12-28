export const settingsSections = [
  ["business", "Business"],
  ["team", "Team"],
  ["whatsapp", "WhatsApp"],
] as const;
export type SettingsSection = (typeof settingsSections)[number][0];

export type Screen =
  | "inbox"
  | "campaigns"
  | "contacts"
  | "templates"
  | "quick-replies"
  | "reports"
  | "users"
  | "setup"
  | `settings/${SettingsSection}`;

/** The address of a screen. A screen without its workspace is the entry page. */
export const screenPath = (workspace: string | undefined, screen: string) =>
  workspace ? `/w/${encodeURIComponent(workspace)}/${screen}` : "/";

/** Splits an address into its workspace, screen and the part below it. */
export function readPath(pathname: string) {
  const [, prefix, workspace = "", screen = "", section = ""] =
    pathname.split("/");
  return prefix === "w"
    ? { workspace, screen, section }
    : { workspace: "", screen: "inbox", section: "" };
}

/** Screens that agents cannot open, even with the address. */
export const managerScreens = ["reports", "users", "setup"];
