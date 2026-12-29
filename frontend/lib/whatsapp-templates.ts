import type { Template } from "@/lib/api";

/** {{customer_name}} or {{1}}: the two kinds of variable Meta has. */
export const variables = /\{\{([a-z_]+|[1-9][0-9]{0,2})\}\}/g;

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
  return [...new Set([...body.matchAll(variables)].map((match) => match[1]))];
}

export function templateText(body: string, values: Record<string, string>) {
  return body.replace(
    variables,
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

/** What a location header needs. */
export const placeFields = [
  { key: "location.name", label: "Place name", max: 1024 },
  { key: "location.address", label: "Address", max: 1024 },
  { key: "location.position", label: "Map position", max: 60 },
];

/** Whether a value is "9.9312, 76.2673", the way Google Maps copies a place. */
export function isPosition(value: string) {
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(value);
  return !!match && Math.abs(+match[1]) <= 90 && Math.abs(+match[2]) <= 180;
}

/** The header and button values an agent supplies, keyed as the API expects. */
export function templateExtraFields(
  template: Pick<Template, "header_parameter" | "buttons" | "header_format">,
) {
  const fields: { key: string; label: string; max: number }[] = [];
  if (template.header_format === "LOCATION") fields.push(...placeFields);
  if (template.header_parameter)
    fields.push({
      key: "header",
      label: `Header: ${templateFieldLabel(template.header_parameter)}`,
      max: 1024,
    });
  template.buttons.forEach((button, index) => {
    if (button.type === "URL" && button.url?.includes("{{"))
      fields.push({
        key: `button.${index}`,
        label: `${button.text} link ending`,
        max: 1024,
      });
    if (button.type === "COPY_CODE")
      fields.push({ key: `button.${index}`, label: "Coupon code", max: 20 });
  });
  return fields;
}

/** The text the server will store for this send. */
export function renderedTemplate(
  template: Pick<
    Template,
    "header" | "body" | "footer" | "buttons" | "header_format"
  >,
  values: Record<string, string>,
  extra: Record<string, string>,
) {
  const header =
    template.header_format === "LOCATION"
      ? ["location.name", "location.address"]
          .map((key) => templateValue(extra, key))
          .filter(Boolean)
          .join("\n")
      : template.header.replace(
          variables,
          (token) => templateValue(extra, "header") || token,
        );
  const labels = template.buttons
    .map((b) => `[${b.type === "COPY_CODE" ? "Copy offer code" : b.text}]`)
    .join("\n");
  return [header, templateText(template.body, values), template.footer, labels]
    .filter(Boolean)
    .join("\n\n");
}
