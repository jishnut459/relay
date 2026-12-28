import type { Definition, HeaderFormat, Purpose, TemplateButton } from "./api";
import { templateFields } from "./whatsapp-templates.ts";

export const starterGroups = [
  "Orders",
  "Appointments",
  "Payments",
  "Offers",
  "Festivals",
  "Feedback",
] as const;

/** Something a message can include. */
export type Tick = {
  key: string;
  label: string;
  /** Ticked from the start. Never when it needs a link or a file as well. */
  on?: boolean;
  button?: TemplateButton;
  file?: HeaderFormat;
  footer?: string;
};

type Has = (key: string) => boolean;

/** A moment to write to customers, with the message for any set of ticks. */
export type Starter = {
  label: string;
  group: (typeof starterGroups)[number];
  ticks: Tick[];
  body: (has: Has) => string;
};

const samples: Record<string, string> = {
  customer_name: "Priya",
  order_number: "#1042",
  amount: "₹2,450",
  delivery_day: "Friday",
  appointment_date: "Tuesday at 10 am",
  due_date: "5 March",
  discount: "20% off",
  end_date: "Sunday",
  product_name: "blue cotton kurta",
  festival_name: "Diwali",
};

const name: Tick = { key: "name", label: "Customer name", on: true };
const number: Tick = { key: "number", label: "Order number", on: true };
const amount: Tick = { key: "amount", label: "Amount", on: true };
const picture: Tick = { key: "picture", label: "Picture", file: "IMAGE" };
const optOut: Tick = {
  key: "stop",
  label: "How to opt out",
  on: true,
  footer: "Reply STOP to opt out",
};
const reply = (text: string, on = false): Tick => ({
  key: text,
  label: `“${text}” button`,
  on,
  button: { type: "QUICK_REPLY", text },
});
const website = (text: string): Tick => ({
  key: text,
  label: `“${text}” button with a link`,
  button: { type: "URL", text },
});

const hi = (has: Has) => (has("name") ? "Hi {{customer_name}}, " : "Hello, ");
const order = (has: Has) => (has("number") ? " {{order_number}}" : "");

export const starters: Starter[] = [
  {
    group: "Orders",
    label: "Order confirmed",
    ticks: [
      name,
      number,
      { ...amount, label: "Order total", on: false },
      reply("Get help"),
    ],
    body: (has) =>
      `${hi(has)}thank you for your order${order(has)}.${has("amount") ? " The total is {{amount}}." : ""} We will message you when it ships.`,
  },
  {
    group: "Orders",
    label: "Order shipped",
    ticks: [
      name,
      number,
      { key: "day", label: "Delivery day", on: true },
      website("Track order"),
    ],
    body: (has) =>
      `${hi(has)}your order${order(has)} is on its way.${has("day") ? " It should arrive by {{delivery_day}}." : ""}`,
  },
  {
    group: "Orders",
    label: "Order ready for pickup",
    ticks: [name, number, reply("On my way")],
    body: (has) =>
      `${hi(has)}your order${order(has)} is ready. You can collect it during opening hours.`,
  },
  {
    group: "Appointments",
    label: "Appointment confirmed",
    ticks: [
      name,
      { key: "time", label: "Date and time", on: true },
      reply("Reschedule"),
    ],
    body: (has) =>
      `${hi(has)}your appointment is confirmed${has("time") ? " for {{appointment_date}}" : ""}. We look forward to seeing you.`,
  },
  {
    group: "Appointments",
    label: "Appointment reminder",
    ticks: [
      name,
      { key: "time", label: "Date and time", on: true },
      reply("Confirm", true),
      reply("Reschedule", true),
    ],
    body: (has) =>
      `${hi(has)}this is a reminder about your appointment${has("time") ? " on {{appointment_date}}" : ""}. Reply if you need to change it.`,
  },
  {
    group: "Payments",
    label: "Invoice ready",
    ticks: [
      name,
      number,
      amount,
      { key: "pdf", label: "Invoice PDF", file: "DOCUMENT" },
    ],
    body: (has) =>
      `${hi(has)}your invoice${has("number") ? " for order {{order_number}}" : ""} is ready.${has("amount") ? " The total is {{amount}}." : ""} Thank you.`,
  },
  {
    group: "Payments",
    label: "Payment due",
    ticks: [
      name,
      amount,
      { key: "day", label: "Due date", on: true },
      website("Pay now"),
    ],
    body: (has) =>
      `${hi(has)}your payment${has("amount") ? " of {{amount}}" : ""} is due${has("day") ? " on {{due_date}}" : " soon"}. Please ignore this if you have already paid.`,
  },
  {
    group: "Payments",
    label: "Payment received",
    ticks: [name, amount],
    body: (has) =>
      `${hi(has)}we received your payment${has("amount") ? " of {{amount}}" : ""}. Thank you.`,
  },
  {
    group: "Offers",
    label: "Special offer",
    ticks: [
      name,
      { key: "day", label: "Last day", on: true },
      picture,
      website("Shop now"),
      optOut,
    ],
    body: (has) =>
      `${hi(has)}enjoy {{discount}} on your next visit${has("day") ? " until {{end_date}}" : ""}. We hope to see you.`,
  },
  {
    group: "Offers",
    label: "Back in stock",
    ticks: [name, picture, reply("Keep one for me", true), optOut],
    body: (has) =>
      `${hi(has)}the {{product_name}} is back in stock. Reply and we’ll keep one for you.`,
  },
  {
    group: "Festivals",
    label: "Festival greetings",
    ticks: [name, picture, optOut],
    body: (has) =>
      `${hi(has)}warm wishes to you and your family for {{festival_name}} from all of us.`,
  },
  {
    group: "Festivals",
    label: "Festival offer",
    ticks: [
      name,
      { key: "day", label: "Last day", on: true },
      picture,
      website("Shop now"),
      optOut,
    ],
    body: (has) =>
      `${hi(has)}celebrate {{festival_name}} with us: enjoy {{discount}}${has("day") ? " until {{end_date}}" : ""}.`,
  },
  {
    group: "Feedback",
    label: "Visit feedback",
    ticks: [name, reply("Great", true), reply("Could be better", true)],
    body: (has) =>
      `${hi(has)}thank you for visiting. How was your experience with us?`,
  },
  {
    group: "Feedback",
    label: "Order feedback",
    ticks: [
      name,
      { ...number, on: false },
      reply("Great", true),
      reply("Could be better", true),
    ],
    body: (has) =>
      `${hi(has)}your order${order(has)} was delivered. How did we do?`,
  },
];

export const firstTicks = (starter: Starter) =>
  starter.ticks.filter((tick) => tick.on).map((tick) => tick.key);

/** The template for a moment with the chosen ticks. */
export function starterDefinition(
  { label, group, ticks, body }: Starter,
  chosen: string[],
): Partial<Definition> {
  const included = ticks.filter((tick) => chosen.includes(tick.key));
  const text = body((key) => chosen.includes(key));
  return {
    name: label.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
    category:
      group === "Offers" || group === "Festivals" ? "MARKETING" : "UTILITY",
    purpose: group.toLowerCase() as Purpose,
    header_format: included.find((tick) => tick.file)?.file,
    body: text,
    footer: included.find((tick) => tick.footer)?.footer ?? "",
    buttons: included.flatMap((tick) => (tick.button ? [tick.button] : [])),
    examples: Object.fromEntries(
      templateFields(text).map((field) => [field, samples[field]]),
    ),
  };
}
