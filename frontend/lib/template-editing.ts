import type { Definition, TemplateButton } from "./api";
import {
  contactNameFor,
  templateFields,
  templateValue,
} from "./whatsapp-templates.ts";

const token = /\{\{([a-z_]+|[1-9][0-9]?)\}\}/g;

/** What a changing word stands for. Each kind becomes a name Meta accepts. */
export type Kind = "name" | "order" | "amount" | "date" | "other";

export const kinds: Record<Kind, string> = {
  name: "Customer name (fills itself in)",
  order: "Order number",
  amount: "Amount",
  date: "Date or time",
  other: "Something else",
};

// The inbox fills in each of the customer's names by itself.
const fieldNames: Record<Kind, string[]> = {
  name: ["customer_name", "contact_name", "full_name"],
  order: ["order_number"],
  amount: ["amount"],
  date: ["date"],
  other: ["detail"],
};

export function kindOf(field: string): Kind {
  if (contactNameFor(field, "x")) return "name";
  if (/(^|_)(order|invoice|booking)(_|$)/.test(field)) return "order";
  if (/(^|_)(amount|total|price|balance)(_|$)/.test(field)) return "amount";
  if (/(^|_)(date|day|time)(_|$)/.test(field)) return "date";
  return "other";
}

/** A first guess from the words themselves and what stands before them. */
export function guessKind(words: string, before: string): Kind {
  if (/(^|\s)(hi|hello|hey|dear|hola|नमस्ते|வணக்கம்)[\s,]*$/i.test(before))
    return "name";
  if (/[₹$€£]|\brs\b/i.test(words)) return "amount";
  if (
    /(sun|mon|tues|wednes|thurs|fri|satur)day|\b(today|tomorrow|noon|morning|evening)\b|\d\s*(am|pm)\b|\d[:/]\d\d|\d\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*\d/i.test(
      words,
    )
  )
    return "date";
  if (/#|\d{3}/.test(words)) return "order";
  return "other";
}

/** Meta wants every name used once, so a second one gets a letter. */
function unused(names: string[], taken: string[]) {
  const free = names.find((name) => !taken.includes(name));
  if (free) return free;
  for (const letter of "bcdefghijklmnopqrstuvwxyz")
    if (!taken.includes(`${names[0]}_${letter}`))
      return `${names[0]}_${letter}`;
  return names[0];
}

export const fieldFor = (kind: Kind, taken: string[]) =>
  unused(fieldNames[kind], taken);

/** Turns "Table number" into a field name, or "" without English letters. */
export function fieldFromLabel(label: string, taken: string[]) {
  const name = label
    .toLowerCase()
    .replace(/[^a-z]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return name && unused([name], taken);
}

export type Piece = { text: string; field?: string };

/** Splits a message into plain text and changing words. */
export const pieces = (text: string): Piece[] =>
  text
    .split(/(\{\{(?:[a-z_]+|[1-9][0-9]?)\}\})/)
    .filter(Boolean)
    .map((part) => ({ text: part, field: templateFields(part)[0] }))
    .map((part) =>
      part.field === undefined || part.text !== `{{${part.field}}}`
        ? { text: part.text }
        : part,
    );

export type Changed = {
  text: string;
  field: string;
  example: string;
  /** Where the changing word ends. */
  end: number;
};

/** Makes the selected words change for each customer, or says why not. */
export function makeChanging(
  text: string,
  start: number,
  end: number,
  most: number,
): Changed | { problem: string } {
  // Spaces and formatting marks around the words stay in the message.
  while (start < end && /[\s*_~]/.test(text[start])) start++;
  while (end > start && /[\s*_~]/.test(text[end - 1])) end--;
  if (start >= end) return { problem: "Select words in the message first." };
  const example = text.slice(start, end);
  for (const match of text.matchAll(token))
    if (match.index < end && match.index + match[0].length > start)
      return { problem: "Part of that already changes. Select plain words." };
  if (/[\n\t{}]/.test(example))
    return { problem: "Select words on one line, without brackets." };
  const taken = templateFields(text);
  if (taken.length >= most)
    return {
      problem:
        most === 1
          ? "The title can have one changing part."
          : `A message can have ${most} changing parts.`,
    };
  const field = fieldFor(guessKind(example, text.slice(0, start)), taken);
  const mark = `{{${field}}}`;
  return {
    text: text.slice(0, start) + mark + text.slice(end),
    field,
    example,
    end: start + mark.length,
  };
}

export const renameField = (text: string, from: string, to: string) =>
  text.replaceAll(`{{${from}}}`, () => `{{${to}}}`);

/** Puts the example back as ordinary words. */
export const keepPlain = (text: string, field: string, example: string) =>
  text.replaceAll(`{{${field}}}`, () => example);

/**
 * A draft with numbered variables, as named ones. Drafts are not in use
 * anywhere yet, and names tell the team what to type.
 */
export function namedDefinition(definition: Definition): Definition {
  if (definition.parameter_format === "NAMED") return definition;
  const examples: Record<string, string> = {};
  const rewrite = (text: string, prefix: string) => {
    const taken: string[] = [];
    return text.replace(token, (_, old: string, at: number) => {
      const example = templateValue(definition.examples, prefix + old);
      const field = fieldFor(guessKind(example, text.slice(0, at)), taken);
      taken.push(field);
      examples[prefix + field] = example;
      return `{{${field}}}`;
    });
  };
  return {
    ...definition,
    parameter_format: "NAMED",
    header: rewrite(definition.header, "header:"),
    body: rewrite(definition.body, ""),
    examples,
  };
}

const ending = "{{1}}";

/** A website button's link, and whether its ending changes per customer. */
export function linkParts(url = "") {
  const changes = url.endsWith(ending);
  return { link: changes ? url.slice(0, -ending.length) : url, changes };
}

export const linkFrom = (link: string, changes: boolean) =>
  link + (changes ? ending : "");

/** Changes what a button does and drops the settings that no longer apply. */
export const buttonOfType = (
  button: TemplateButton,
  type: TemplateButton["type"],
): TemplateButton =>
  type === "COPY_CODE" ? { type } : { type, text: button.text };
