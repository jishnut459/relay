export type InviteRow = { name: string; email: string };

/** Reads "name, email" lines or two columns copied from a spreadsheet. */
export function parsePasted(text: string): InviteRow[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.split(/[\t,;]/).map((part) => part.trim()))
    .filter((parts) => parts.some(Boolean))
    .map((parts) => {
      const email = [...parts].reverse().find((p) => p.includes("@"));
      const name = parts.find((p) => p && p !== email) ?? "";
      return { name, email: email ?? "" };
    });
}

export function rowProblems(
  rows: InviteRow[],
  existingEmails: string[],
): string[] {
  const existing = new Set(existingEmails.map((e) => e.toLowerCase()));
  const seen = new Set<string>();
  return rows.map(({ name, email }) => {
    const value = email.trim().toLowerCase();
    if (!value) return name.trim() ? "Enter a valid email" : "";
    if (!/^[^\s@]+@[^\s@]+$/.test(value)) return "Enter a valid email";
    if (seen.has(value)) return "Listed twice";
    seen.add(value);
    return existing.has(value) ? "Already a member or invited" : "";
  });
}
