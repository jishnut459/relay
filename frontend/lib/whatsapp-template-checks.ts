import type { Definition, TemplateButton } from "./api";
import { formatOf, linkParts } from "./template-editing.ts";
import { isFile } from "./whatsapp-template-files.ts";
import {
  isPosition,
  templateFields,
  templateValue,
  validTemplateValue,
  variables,
} from "./whatsapp-templates.ts";

/** A problem, and the field of the editor it is shown under. */
export type Check = {
  level: "error" | "warning";
  field: string;
  message: string;
};

export const buttonLimits: Record<TemplateButton["type"], number> = {
  QUICK_REPLY: 10,
  URL: 2,
  PHONE_NUMBER: 1,
  COPY_CODE: 1,
};
const promotional = /\b(offers?|sales?|discounts?)\b|% ?off\b/i;
const count = (text: string) => [...text].length;

/** People write numbers with spaces and brackets; Meta wants digits only. */
export const phoneNumber = (value = "") => value.replace(/[\s().-]/g, "");

/** A name as Meta takes it: small letters, digits and underscores. */
export const templateName = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9_]/g, "_");

/** Why text with leftover brackets does not hold a variable. */
function brokenVariable(rest: string) {
  const inside = /\{\{([^{}]*)\}\}/.exec(rest)?.[1];
  if (inside === undefined || !inside.trim())
    return "A variable is not closed. Write it like {{1}} or {{customer_name}}.";
  return /\s/.test(inside)
    ? "Variable names can’t have spaces. Use an underscore, like {{order_total}}."
    : `Use only small letters and underscores in {{${inside}}}, or a number.`;
}

/** The same rules the server applies, each under the field that breaks it. */
export function templateChecks(d: Definition): Check[] {
  const checks: Check[] = [];
  const need = (ok: boolean, field: string, message: string) => {
    if (!ok) checks.push({ level: "error", field, message });
  };
  const sample = (key: string) =>
    validTemplateValue(templateValue(d.examples, key));

  if (!d.name) need(false, "name", "Enter a template name.");
  else
    need(
      /^[a-z0-9_]{1,512}$/.test(d.name),
      "name",
      "Use only small letters, numbers and underscores.",
    );
  need(
    /^[a-z]{2,3}(_[A-Z]{2})?$/.test(d.language),
    "language",
    "Enter Meta’s language code, such as zh_TW.",
  );

  need(
    !isFile(d.header_format) || !!d.header_media_id,
    "file",
    "Choose a sample file.",
  );
  const position = templateValue(d.usual_place ?? {}, "location.position");
  need(
    d.header_format !== "LOCATION" || !position.trim() || isPosition(position),
    "location.position",
    "Write the map position like 9.9312, 76.2673.",
  );

  const numbered = formatOf(d) === "POSITIONAL";
  for (const part of ["header", "body"] as const) {
    const text = d[part];
    const fields = templateFields(text);
    const rest = text.replace(variables, "");
    if (/\{\{|\}\}/.test(rest)) need(false, part, brokenVariable(rest));
    if (numbered && fields.some((field) => !/^\d/.test(field)))
      need(
        false,
        part,
        "Use only numbers or only names in one template, not both.",
      );
    else if (numbered)
      need(
        fields.every((_, index) => fields.includes(String(index + 1))),
        part,
        "Number the variables {{1}}, {{2}} without gaps.",
      );
  }

  const emoji = /[\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{1F000}-\u{1FAFF}]/u;
  const headerFields = templateFields(d.header);
  need(count(d.header) <= 60, "header", "Use up to 60 characters.");
  need(
    [...d.header.matchAll(variables)].length <= 1,
    "header",
    "The header can have only one variable.",
  );
  need(
    !emoji.test(d.header) && !/[*_~`]/.test(d.header.replace(variables, "")),
    "header",
    "Meta does not allow emoji or * _ ~ in the header.",
  );

  const body = d.body.trim();
  const fields = templateFields(body);
  need(!!body, "body", "Enter the body text.");
  need(count(d.body) <= 1024, "body", "Use up to 1024 characters.");
  need(
    !body.startsWith("{{"),
    "body",
    "The body can’t start with a variable. Add a word before it.",
  );
  need(
    !body.endsWith("}}"),
    "body",
    "The body can’t end with a variable. Add a word or a full stop after it.",
  );
  if (!numbered)
    for (const field of fields)
      need(
        body.split(`{{${field}}}`).length === 2,
        "body",
        `{{${field}}} is used twice. Meta allows each name once.`,
      );

  need(count(d.footer) <= 60, "footer", "Use up to 60 characters.");
  need(
    !/[{}\r\n\t]/.test(d.footer),
    "footer",
    "The footer can’t have variables or curly brackets.",
  );
  need(
    !emoji.test(d.footer),
    "footer",
    "Meta does not allow emoji in the footer.",
  );

  for (const key of [...headerFields.map((f) => `header:${f}`), ...fields])
    need(
      sample(key),
      `sample.${key}`,
      `Add a sample for {{${key.replace("header:", "")}}}.`,
    );

  need(d.buttons.length <= 10, "buttons", "Use at most 10 buttons.");
  const used: Partial<Record<TemplateButton["type"], number>> = {};
  const replies = new Set<string>();
  d.buttons.forEach((button, index) => {
    const at = (field: string) => `button.${index}.${field}`;
    used[button.type] = (used[button.type] ?? 0) + 1;
    need(
      used[button.type]! <= buttonLimits[button.type],
      at("type"),
      "Use up to 10 custom, 2 website, 1 call and 1 offer code button.",
    );
    const label = button.text?.trim() ?? "";
    if (button.type !== "COPY_CODE") {
      need(!!label, at("text"), "Enter the button text.");
      need(
        count(label) <= 40 && !/[{}]/.test(label),
        at("text"),
        "Use up to 40 characters, without curly brackets.",
      );
    }
    if (button.type === "QUICK_REPLY" && label) {
      need(
        !replies.has(label),
        at("text"),
        "Another button has this text. Change one.",
      );
      replies.add(label);
    }
    if (button.type === "URL") {
      const url = button.url?.trim() ?? "";
      const { link, changes } = linkParts(url);
      if (!link) need(false, at("url"), "Enter the website link.");
      else
        need(
          /^https:\/\/[^\s/{}]+[^\s{}]*$/.test(link) && count(url) <= 2000,
          at("url"),
          "Use a full link that starts with https://, without spaces.",
        );
      need(
        !changes || validTemplateValue(button.example),
        at("example"),
        "Add a sample of the ending.",
      );
    }
    if (button.type === "PHONE_NUMBER")
      need(
        /^\+?[0-9]{7,20}$/.test(phoneNumber(button.phone_number)),
        at("phone"),
        "Enter the phone number with its country code.",
      );
    if (button.type === "COPY_CODE") {
      need(
        d.category === "MARKETING",
        at("type"),
        "Offer codes need the Marketing category.",
      );
      need(
        validTemplateValue(button.example) && count(button.example!) <= 20,
        at("example"),
        "Enter a sample code of up to 20 characters.",
      );
    }
  });

  const words = [d.header, d.body, d.footer, ...d.buttons.map((b) => b.text)];
  if (d.category === "UTILITY" && words.some((w) => promotional.test(w ?? "")))
    checks.push({
      level: "warning",
      field: "category",
      message: "This reads like a promotion. Meta may move it to Marketing.",
    });
  return checks;
}

/** Meta rejects quick replies split by other buttons. */
export function orderButtons(buttons: TemplateButton[]): TemplateButton[] {
  const first = (b: TemplateButton) => b.type === "QUICK_REPLY";
  return [...buttons.filter(first), ...buttons.filter((b) => !first(b))];
}

/** WhatsApp desktop cannot show these layouts. */
export function desktopHidden(buttons: TemplateButton[]): boolean {
  const replies = buttons.filter((b) => b.type === "QUICK_REPLY").length;
  return buttons.length >= 4 || (replies > 0 && replies < buttons.length);
}
