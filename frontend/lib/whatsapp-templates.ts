import type { Template } from "@/lib/api";

export const languages: Record<string, string> = {
  en_US: "English (US)",
  en_GB: "English (UK)",
  en: "English",
  hi: "Hindi",
  es: "Spanish",
  es_MX: "Spanish (Mexico)",
  fr: "French",
  de: "German",
  it: "Italian",
  pt_BR: "Portuguese (Brazil)",
  ar: "Arabic",
  id: "Indonesian",
  ta: "Tamil",
  ml: "Malayalam",
};

export function languageLabel(code: string) {
  return Object.hasOwn(languages, code) ? `${languages[code]} · ${code}` : code;
}

export function templateMatches(
  template: Pick<Template, "name" | "body" | "footer">,
  query: string,
) {
  const normalized = query.trim().toLowerCase();
  return (
    template.name.toLowerCase().includes(normalized) ||
    template.name.replaceAll("_", " ").toLowerCase().includes(normalized) ||
    template.body.toLowerCase().includes(normalized) ||
    template.footer.toLowerCase().includes(normalized)
  );
}

export function templateFields(body: string) {
  return [
    ...new Set(
      [...body.matchAll(/\{\{([a-z_]+|[1-9][0-9]?)\}\}/g)].map(
        (match) => match[1],
      ),
    ),
  ];
}

export function templateText(body: string, values: Record<string, string>) {
  return body.replace(
    /\{\{([a-z_]+|[1-9][0-9]?)\}\}/g,
    (token, field: string) => templateValue(values, field) || token,
  );
}

export function templateValue(values: Record<string, string>, field: string) {
  return Object.hasOwn(values, field) ? values[field] : "";
}

export function validTemplateValue(value: string | undefined) {
  return (
    !!value?.trim() &&
    new TextEncoder().encode(value).length <= 1024 &&
    !/[\r\n\t\x00]/.test(value)
  );
}

export function templateFieldLabel(field: string) {
  if (/^\d+$/.test(field)) return `Template value ${field}`;
  const label = field.replaceAll("_", " ").trim();
  return label.charAt(0).toUpperCase() + label.slice(1) || field;
}

export function contactNameFor(field: string, name: string) {
  switch (field) {
    case "name":
    case "customer_name":
    case "contact_name":
    case "full_name":
    case "customer_full_name":
      return name;
    case "first_name":
    case "customer_first_name":
    case "contact_first_name":
      return name.trim().split(/\s+/)[0];
    default:
      return "";
  }
}
