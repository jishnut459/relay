import type { LibraryEntry, Purpose } from "./api";
import {
  contactNameFor,
  languageLabel,
  templateFields,
  templateMatches,
  templateValue,
} from "./whatsapp-templates.ts";

export type StatusFilter = "" | "approved" | "rejected" | "review" | "draft";
type StatusKind = Exclude<StatusFilter, ""> | "other";

/** One name on the Templates screen, with a version for each language. */
export type Row = {
  key: string;
  name: string;
  purpose?: Purpose;
  entries: LibraryEntry[];
  /** The version that most needs attention. */
  lead: LibraryEntry;
};

export const purposes: Record<Purpose, string> = {
  orders: "Orders",
  appointments: "Appointments",
  payments: "Payments",
  offers: "Offers",
  festivals: "Festivals",
  feedback: "Feedback",
};

const attention: StatusKind[] = [
  "rejected",
  "draft",
  "review",
  "other",
  "approved",
];

/** "ORDER_SENT" and "order_sent" both read "Order sent". */
export function plainWords(code: string) {
  const words = code.toLowerCase().replaceAll("_", " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export const plainName = (name: string) => plainWords(name) || "Untitled draft";

export const entryKey = (entry: LibraryEntry) =>
  entry.id || `${entry.name}:${entry.language}`;

export function statusKind(status: string): StatusKind {
  switch (status) {
    case "APPROVED":
      return "approved";
    case "REJECTED":
      return "rejected";
    case "DRAFT":
      return "draft";
    case "PENDING":
    case "IN_APPEAL":
    case "SUBMISSION_UNCONFIRMED":
      return "review";
    default:
      return "other";
  }
}

export const statusLabel = (status: string) =>
  statusKind(status) === "review" ? "In review" : plainWords(status);

/** Meta sends codes such as INVALID_FORMAT, and sometimes sentences. */
export const rejectionText = (reason: string) =>
  /^[A-Z_]+$/.test(reason) ? plainWords(reason) : reason;

export function statusText(entry: LibraryEntry) {
  const kind = statusKind(entry.status);
  if (kind === "rejected")
    return `Meta rejected this. ${rejectionText(entry.rejection ?? "")}`.trim();
  const note = entry.unsupported || entry.notice;
  if (note) return note;
  switch (kind) {
    case "approved":
      return "Approved. Your team can send it from any chat.";
    case "review":
      return "Meta is reviewing this.";
    case "draft":
      return "Draft. Not sent to Meta yet.";
    default:
      return plainWords(entry.status);
  }
}

export function templateRows(entries: LibraryEntry[]): Row[] {
  const rows: Row[] = [];
  for (const entry of entries) {
    const row =
      entry.name &&
      rows.find(
        ({ name, entries }) =>
          name === entry.name &&
          !entries.some(({ language }) => language === entry.language),
      );
    if (row) row.entries.push(entry);
    else
      rows.push({
        key: entryKey(entry),
        name: entry.name,
        entries: [entry],
        lead: entry,
      });
  }
  const urgency = (entry: LibraryEntry) =>
    attention.indexOf(statusKind(entry.status));
  for (const row of rows) {
    row.purpose = row.entries.find((entry) => entry.purpose)?.purpose;
    row.lead = row.entries.reduce((lead, entry) =>
      urgency(entry) < urgency(lead) ? entry : lead,
    );
  }
  return rows;
}

const passes = (entry: LibraryEntry, filter: StatusFilter) =>
  !filter || statusKind(entry.status) === filter;

export function filterRows(rows: Row[], query: string, filter: StatusFilter) {
  return rows.filter(
    ({ entries }) =>
      entries.some((entry) => passes(entry, filter)) &&
      entries.some((entry) => templateMatches(entry, query)),
  );
}

export function statusCounts(rows: Row[]): Record<StatusFilter, number> {
  const count = (filter: StatusFilter) => filterRows(rows, "", filter).length;
  return {
    "": count(""),
    approved: count("approved"),
    rejected: count("rejected"),
    review: count("review"),
    draft: count("draft"),
  };
}

export function groupRows(rows: Row[]) {
  return [...(Object.keys(purposes) as Purpose[]), undefined]
    .map((purpose) => ({
      label: purpose ? purposes[purpose] : "Other",
      rows: rows.filter((row) => row.purpose === purpose),
    }))
    .filter((group) => group.rows.length > 0);
}

/** The version of a row to show when no language was chosen. */
export const firstEntry = (row: Row, filter: StatusFilter) =>
  passes(row.lead, filter)
    ? row.lead
    : row.entries.find((entry) => passes(entry, filter));

/** The selection after choosing a filter: the language the filter found. */
export function selectionFor(
  rows: Row[],
  selected: string,
  filter: StatusFilter,
) {
  const row = rows.find(({ entries }) =>
    entries.some((entry) => entryKey(entry) === selected),
  );
  const current = row?.entries.find((entry) => entryKey(entry) === selected);
  const entry =
    current && passes(current, filter)
      ? current
      : row && firstEntry(row, filter);
  return entry ? entryKey(entry) : selected;
}

/** What the phone shows: the selected entry, or the first one on screen. */
export function shownEntry(
  rows: Row[],
  selected: string,
  filter: StatusFilter,
): LibraryEntry | undefined {
  for (const row of rows) {
    const entry = row.entries.find((item) => entryKey(item) === selected);
    if (entry) return entry;
  }
  const first = groupRows(rows)[0]?.rows[0];
  return first && firstEntry(first, filter);
}

/** A template Relay fully understands can be copied into a new draft. */
export const canCopy = (entry: LibraryEntry) =>
  !entry.unsupported && !!entry.name;

export function primaryAction(
  entry: LibraryEntry,
): "fix" | "edit" | "retry" | undefined {
  if (entry.can_retry) return "retry";
  if (entry.editable && entry.draft_id) return "edit";
  if (entry.status === "REJECTED" && canCopy(entry)) return "fix";
}

const nameFields = (entry: LibraryEntry) =>
  [...templateFields(entry.body), entry.header_parameter].filter((field) =>
    contactNameFor(field ?? "", "x"),
  );

export const hasCustomerName = (entry: LibraryEntry) =>
  nameFields(entry).length > 0;

/** The saved examples, with the customer's name filled in where it goes. */
export function valuesFor(entry: LibraryEntry, customer: string) {
  const examples = entry.examples ?? {};
  const values = { ...examples };
  const name = customer.trim();
  if (name)
    for (const field of nameFields(entry))
      values[field] = contactNameFor(field, name);
  const field = entry.header_parameter;
  return {
    values,
    headerValue: field
      ? (name && contactNameFor(field, name)) ||
        templateValue(examples, `header:${field}`)
      : "",
  };
}

/** "Hindi" for a language Relay knows, otherwise Meta's code. */
export const languageName = (code: string) =>
  languageLabel(code).split(" · ")[0] || "No language";
