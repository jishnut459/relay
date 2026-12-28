import type { Definition, TemplateButton } from "./api";
import {
  templateFields,
  templateValue,
  validTemplateValue,
} from "./whatsapp-templates.ts";

export type Check = { level: "error" | "warning"; message: string };

const limits: Record<TemplateButton["type"], number> = {
  QUICK_REPLY: 10,
  URL: 2,
  PHONE_NUMBER: 1,
  COPY_CODE: 1,
};
const variable = /\{\{([a-z_]+|[1-9][0-9]?)\}\}/g;
const promotional = /\b(offers?|sales?|discounts?)\b|% ?off\b/i;
const count = (text: string) => [...text].length;

export const isDynamicLink = (button: TemplateButton) =>
  button.type === "URL" && !!button.url?.includes("{{");

/** People write numbers with spaces and brackets; Meta wants digits only. */
export const phoneNumber = (value = "") => value.replace(/[\s().-]/g, "");

/** Turns "Order shipped" into a name Meta accepts, or "" without letters. */
export function templateName(value: string) {
  const name = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
    .replace(/[^a-z0-9_]/g, "")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  return /[a-z]/.test(name) ? name : "";
}

/** The same rules the server applies, so problems show before Submit. */
export function templateChecks(d: Definition): Check[] {
  const errors: string[] = [];
  const need = (ok: boolean, message: string) => {
    if (!ok && !errors.includes(message)) errors.push(message);
  };
  const wellFormed = (text: string) =>
    !/\{\{|\}\}/.test(text.replace(variable, ""));
  const sample = (key: string) =>
    validTemplateValue(templateValue(d.examples, key));

  need(
    /^[a-z0-9_]{1,512}$/.test(d.name),
    "Give the template a short name in English letters.",
  );
  need(/^[a-z]{2,3}(_[A-Z]{2})?$/.test(d.language), "Choose a language.");

  // Meta wants either names or 1, 2, 3 without gaps, never a mix.
  const rightFormat = (text: string) => {
    const names = templateFields(text);
    if (d.parameter_format === "NAMED")
      need(
        names.every((name) => !/^\d/.test(name)),
        "Choose what each changing part is.",
      );
    else
      need(
        names.every((_, index) => names.includes(String(index + 1))),
        "Number the variables {{1}}, {{2}} without gaps.",
      );
  };
  rightFormat(d.body);
  rightFormat(d.header);
  const emoji = /[\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{1F000}-\u{1FAFF}]/u;
  need(
    !emoji.test(d.header) && !/[*_~`]/.test(d.header.replace(variable, "")),
    "Meta does not allow emoji or * _ ~ in the title.",
  );
  need(!emoji.test(d.footer), "Meta does not allow emoji in the small print.");

  need(!d.header_format || !!d.header_media_id, "Choose a sample file.");

  const body = d.body.trim();
  const fields = templateFields(body);
  need(!!body, "Write the message.");
  need(count(d.body) <= 1024, "Keep the message within 1024 characters.");
  need(
    !body.startsWith("{{") && !body.endsWith("}}"),
    "Add a word before and after. Meta rejects messages that start or end with a changing part.",
  );
  need(wellFormed(body), "Remove the curly brackets from the message.");
  need(fields.length <= 20, "A message can have 20 changing parts.");
  if (d.parameter_format === "NAMED")
    need(
      [...body.matchAll(variable)].length === fields.length,
      "The same changing part is used twice. Remove one.",
    );
  need(fields.every(sample), "Give every changing part an example.");

  const header = [...d.header.matchAll(variable)];
  need(count(d.header) <= 60, "Keep the title within 60 characters.");
  need(header.length <= 1, "The title can have one changing part.");
  need(wellFormed(d.header), "Remove the curly brackets from the title.");
  need(
    header.every((match) => sample(`header:${match[1]}`)),
    "Give the changing part of the title an example.",
  );
  need(
    count(d.footer) <= 60 && !/[{}\r\n\t]/.test(d.footer),
    "Keep the small print to 60 characters on one line, without curly brackets.",
  );

  need(d.buttons.length <= 10, "Use at most 10 buttons.");
  const used: Partial<Record<TemplateButton["type"], number>> = {};
  const replies = new Set<string>();
  for (const button of d.buttons) {
    used[button.type] = (used[button.type] ?? 0) + 1;
    need(
      used[button.type]! <= limits[button.type],
      "Use up to 10 reply, 2 website, 1 call and 1 copy code button.",
    );
    const label = button.text?.trim() ?? "";
    if (button.type !== "COPY_CODE")
      need(
        !!label && count(label) <= 40 && !/[{}]/.test(label),
        "Give every button a label of up to 40 characters.",
      );
    if (button.type === "QUICK_REPLY") {
      need(!replies.has(label), "Give each reply button a different label.");
      replies.add(label);
    }
    if (button.type === "URL") {
      const url = button.url?.trim() ?? "";
      const link = url.endsWith("{{1}}") ? url.slice(0, -5) : url;
      need(
        /^https:\/\/[^\s/{}]+[^\s{}]*$/.test(link) && count(url) <= 2000,
        "Give the website button a link that starts with https://.",
      );
      if (isDynamicLink(button))
        need(
          validTemplateValue(button.example),
          "Give the end of the link an example.",
        );
    }
    if (button.type === "PHONE_NUMBER")
      need(
        /^\+?[0-9]{7,20}$/.test(phoneNumber(button.phone_number)),
        "Enter a phone number with its country code.",
      );
    if (button.type === "COPY_CODE") {
      need(
        d.category === "MARKETING",
        "Copy code buttons need the Marketing category.",
      );
      need(
        validTemplateValue(button.example) && count(button.example!) <= 20,
        "Enter a sample code of up to 20 characters.",
      );
    }
  }

  const checks: Check[] = errors.map((message) => ({
    level: "error",
    message,
  }));
  const words = [d.header, d.body, d.footer, ...d.buttons.map((b) => b.text)];
  if (d.category === "UTILITY" && words.some((w) => promotional.test(w ?? "")))
    checks.push({
      level: "warning",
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
