import type { Definition, TemplateButton } from "./api";
import { templateFields, variables } from "./whatsapp-templates.ts";

/** The parts of a message that can hold variables, and their sample keys. */
export const samplePrefix = { header: "header:", body: "" } as const;
export type TextPart = keyof typeof samplePrefix;

type Texts = Pick<Definition, TextPart>;
const isNumber = (field: string) => /^\d/.test(field);
const allFields = ({ header, body }: Texts) =>
  templateFields(`${header}\n${body}`);

/** Meta takes numbers or names, never both. The text says which. */
export const formatOf = (texts: Texts): Definition["parameter_format"] =>
  allFields(texts).some(isNumber) ? "POSITIONAL" : "NAMED";

/** The variable to add next: a number, or a name where names are in use. */
export function nextVariable(texts: Texts, part: TextPart) {
  const used = templateFields(texts[part]);
  if (allFields(texts).some((field) => !isNumber(field))) {
    if (!used.includes("variable")) return "variable";
    for (const letter of "bcdefghijklmnopqrstuvwxyz")
      if (!used.includes(`variable_${letter}`)) return `variable_${letter}`;
  }
  return String(Math.max(0, ...used.filter(isNumber).map(Number)) + 1);
}

/** Replaces numbers by their place in the text, so {{1}}, {{3}} closes up. */
function renumbered(text: string, order: string[]) {
  return text.replace(variables, (token, field: string) =>
    order.includes(field) ? `{{${order.indexOf(field) + 1}}}` : token,
  );
}

const outOfOrder = (fields: string[]) =>
  fields.every(isNumber) &&
  fields.some((field, index) => field !== String(index + 1));

/**
 * Numbers each part's variables 1, 2, 3 in reading order, with their samples.
 */
export function tidy<T extends Texts & Pick<Definition, "examples">>(
  definition: T,
): T {
  let next = definition;
  for (const part of ["header", "body"] as const) {
    const order = templateFields(definition[part]);
    if (!outOfOrder(order)) continue;
    const prefix = samplePrefix[part];
    const examples = { ...next.examples };
    order.forEach((field, index) => {
      examples[`${prefix}${index + 1}`] =
        definition.examples[prefix + field] ?? "";
    });
    next = { ...next, [part]: renumbered(definition[part], order), examples };
  }
  return next;
}

/** Where a caret belongs once the text around it was tidied. */
export function tidyCaret(text: string, caret: number) {
  const order = templateFields(text);
  return outOfOrder(order)
    ? renumbered(text.slice(0, caret), order).length
    : caret;
}

/** Splits chosen words from the spaces around them. */
export function chosenWords(text: string, start: number, end: number) {
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  return { start, end, words: text.slice(start, end) };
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
