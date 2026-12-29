import type { Definition, Purpose, TemplateButton } from "./api";
import { templateFields } from "./whatsapp-templates.ts";

export const starterGroups = [
  "Orders",
  "Appointments",
  "Payments",
  "Offers",
  "Festivals",
  "Feedback",
] as const;

/** A ready-made message to start a template from. */
export type Starter = {
  label: string;
  group: (typeof starterGroups)[number];
  body: string;
  /** Has a picture above the message, where files can be used. */
  picture?: boolean;
  buttons?: TemplateButton[];
};

const samples: Record<string, string> = {
  customer_name: "Priya",
  order_number: "1042",
  amount: "₹2,450",
  delivery_day: "Friday",
  appointment_date: "Tuesday at 10 am",
  due_date: "5 March",
  discount: "20% off",
  end_date: "Sunday",
  product_name: "blue cotton kurta",
  festival_name: "Diwali",
};

const reply = (text: string): TemplateButton => ({ type: "QUICK_REPLY", text });

export const starters: Starter[] = [
  {
    group: "Orders",
    label: "Order confirmed",
    body: "Hi {{customer_name}}, thank you for your order {{order_number}}. We will message you when it ships.",
  },
  {
    group: "Orders",
    label: "Order shipped",
    body: "Hi {{customer_name}}, your order {{order_number}} is on its way. It should arrive by {{delivery_day}}.",
  },
  {
    group: "Orders",
    label: "Order ready for pickup",
    body: "Hi {{customer_name}}, your order {{order_number}} is ready. You can collect it during opening hours.",
  },
  {
    group: "Appointments",
    label: "Appointment confirmed",
    body: "Hi {{customer_name}}, your appointment is confirmed for {{appointment_date}}. We look forward to seeing you.",
    buttons: [reply("Reschedule")],
  },
  {
    group: "Appointments",
    label: "Appointment reminder",
    body: "Hi {{customer_name}}, this is a reminder about your appointment on {{appointment_date}}. Reply if you need to change it.",
    buttons: [reply("Confirm"), reply("Reschedule")],
  },
  {
    group: "Payments",
    label: "Invoice ready",
    body: "Hi {{customer_name}}, your invoice for order {{order_number}} is ready. The total is {{amount}}. Thank you.",
  },
  {
    group: "Payments",
    label: "Payment due",
    body: "Hi {{customer_name}}, your payment of {{amount}} is due on {{due_date}}. Please ignore this if you have already paid.",
  },
  {
    group: "Payments",
    label: "Payment received",
    body: "Hi {{customer_name}}, we received your payment of {{amount}}. Thank you.",
  },
  {
    group: "Offers",
    label: "Special offer",
    body: "Hi {{customer_name}}, enjoy {{discount}} on your next visit until {{end_date}}. We hope to see you.",
    picture: true,
    buttons: [{ type: "URL", text: "Shop now" }],
  },
  {
    group: "Offers",
    label: "Back in stock",
    body: "Hi {{customer_name}}, the {{product_name}} is back in stock. Reply and we’ll keep one for you.",
    picture: true,
    buttons: [reply("Keep one for me")],
  },
  {
    group: "Festivals",
    label: "Festival greetings",
    body: "Hi {{customer_name}}, warm wishes to you and your family for {{festival_name}} from all of us.",
    picture: true,
  },
  {
    group: "Festivals",
    label: "Festival offer",
    body: "Hi {{customer_name}}, celebrate {{festival_name}} with us: enjoy {{discount}} until {{end_date}}.",
    picture: true,
    buttons: [{ type: "URL", text: "Shop now" }],
  },
  {
    group: "Feedback",
    label: "Visit feedback",
    body: "Hi {{customer_name}}, thank you for visiting. How was your experience with us?",
    buttons: [reply("Great"), reply("Could be better")],
  },
  {
    group: "Feedback",
    label: "Order feedback",
    body: "Hi {{customer_name}}, your order {{order_number}} was delivered. How did we do?",
    buttons: [reply("Great"), reply("Could be better")],
  },
];

/** The template a ready-made message starts. */
export function starterDefinition(
  { label, group, body, picture, buttons = [] }: Starter,
  files: boolean,
): Partial<Definition> {
  const marketing = group === "Offers" || group === "Festivals";
  return {
    name: label.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
    category: marketing ? "MARKETING" : "UTILITY",
    purpose: group.toLowerCase() as Purpose,
    header_format: picture && files ? "IMAGE" : undefined,
    body,
    footer: marketing ? "Reply STOP to opt out" : "",
    buttons,
    examples: Object.fromEntries(
      templateFields(body).map((field) => [field, samples[field]]),
    ),
  };
}
