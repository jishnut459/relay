import type { Definition, Purpose } from "./api";

export const starterGroups = [
  "Orders",
  "Appointments",
  "Payments",
  "Offers",
  "Festivals",
  "Feedback",
] as const;

export type Starter = {
  label: string;
  group: (typeof starterGroups)[number];
  definition: Partial<Definition>;
};

const customer = { customer_name: "Sam Rivera" };

function starter(
  group: Starter["group"],
  label: string,
  body: string,
  examples: Record<string, string>,
  more: Partial<Definition> = {},
): Starter {
  return {
    group,
    label,
    definition: {
      name: label.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
      category:
        group === "Offers" || group === "Festivals" ? "MARKETING" : "UTILITY",
      purpose: group.toLowerCase() as Purpose,
      body,
      examples: { ...customer, ...examples },
      ...more,
    },
  };
}

export const starters: Starter[] = [
  starter(
    "Orders",
    "Order shipped",
    "Hi {{customer_name}}, your order {{order_number}} is on its way. We’ll let you know when it’s delivered.",
    { order_number: "ORD-1042" },
  ),
  starter(
    "Orders",
    "Order ready for pickup",
    "Hi {{customer_name}}, your order {{order_number}} is ready. You can collect it during opening hours.",
    { order_number: "ORD-1042" },
  ),
  starter(
    "Appointments",
    "Appointment reminder",
    "Hi {{customer_name}}, this is a reminder about your appointment on {{appointment_date}}. Reply if you need to reschedule.",
    { appointment_date: "Tuesday at 10 am" },
  ),
  starter(
    "Appointments",
    "Appointment confirmed",
    "Hi {{customer_name}}, your appointment is confirmed for {{appointment_date}}. We look forward to seeing you.",
    { appointment_date: "Tuesday at 10 am" },
    {
      buttons: [
        { type: "QUICK_REPLY", text: "Confirm" },
        { type: "QUICK_REPLY", text: "Reschedule" },
      ],
    },
  ),
  starter(
    "Payments",
    "Payment due",
    "Hi {{customer_name}}, a payment of {{amount}} is due on {{due_date}}. Reply here if you have a question.",
    { amount: "₹1,200", due_date: "5 March" },
  ),
  starter(
    "Payments",
    "Payment received",
    "Hi {{customer_name}}, we received your payment of {{amount}}. Thank you.",
    { amount: "₹1,200" },
  ),
  starter(
    "Offers",
    "Weekend offer",
    "Hi {{customer_name}}, this weekend you get {{discount}} on your next visit. We hope to see you.",
    { discount: "15% off" },
    { footer: "Reply STOP to opt out" },
  ),
  starter(
    "Offers",
    "Back in stock",
    "Hi {{customer_name}}, {{product_name}} is back in stock. Reply and we’ll keep one for you.",
    { product_name: "Blue cotton kurta" },
    { footer: "Reply STOP to opt out" },
  ),
  starter(
    "Festivals",
    "Festival greetings",
    "Hi {{customer_name}}, warm wishes to you and your family for {{festival_name}} from all of us.",
    { festival_name: "Diwali" },
    { footer: "Reply STOP to opt out" },
  ),
  starter(
    "Festivals",
    "Festival offer",
    "Hi {{customer_name}}, celebrate with us: enjoy {{discount}} until {{end_date}}.",
    { discount: "20% off", end_date: "Sunday" },
    { footer: "Reply STOP to opt out" },
  ),
  starter(
    "Feedback",
    "Visit feedback",
    "Hi {{customer_name}}, thank you for visiting. How was your experience with us?",
    {},
    {
      buttons: [
        { type: "QUICK_REPLY", text: "Great" },
        { type: "QUICK_REPLY", text: "Could be better" },
      ],
    },
  ),
  starter(
    "Feedback",
    "Order feedback",
    "Hi {{customer_name}}, how is everything with order {{order_number}}? Reply and tell us.",
    { order_number: "ORD-1042" },
  ),
];
