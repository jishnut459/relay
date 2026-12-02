type Message = {
  author: "customer" | "agent" | "note";
  text: string;
  time: string;
};

type Conversation = {
  id: number;
  name: string;
  initials: string;
  color: string;
  subject: string;
  time: string;
  unread: boolean;
  assigned: boolean;
  messages: Message[];
};

export const conversations: Conversation[] = [
  {
    id: 1,
    name: "Maya Patel",
    initials: "MP",
    color: "violet",
    subject: "Order #1042",
    time: "10:48 AM",
    unread: false,
    assigned: true,
    messages: [
      {
        author: "customer",
        text: "Hi! I ordered the Field Tote last week. Could you check when order #1042 is expected to arrive?",
        time: "10:42 AM",
      },
      {
        author: "agent",
        text: "Hi Maya! I found your order. It shipped yesterday and should arrive on Friday. I can send you the tracking link here.",
        time: "10:45 AM",
      },
      {
        author: "customer",
        text: "That would be great, thank you!",
        time: "10:48 AM",
      },
    ],
  },
  ...(
    [
      [
        "Leo Chen",
        "LC",
        "blue",
        "Exchange request",
        "10:36 AM",
        "Is the larger size still available?",
        true,
        false,
      ],
      [
        "Amara Okafor",
        "AO",
        "amber",
        "Delivery instructions",
        "10:22 AM",
        "Could you leave it at the front desk?",
        true,
        true,
      ],
      [
        "Noah Williams",
        "NW",
        "green",
        "Product question",
        "9:58 AM",
        "Do you have the tote in olive?",
        true,
        false,
      ],
      [
        "Isabel Rivera",
        "IR",
        "rose",
        "Gift order",
        "9:41 AM",
        "Can I add a gift note to my order?",
        false,
        true,
      ],
      [
        "Sofia Rossi",
        "SR",
        "violet",
        "Shipping address",
        "9:15 AM",
        "I've sent the updated address. Thanks!",
        false,
        false,
      ],
      [
        "Ethan Brooks",
        "EB",
        "blue",
        "Return status",
        "Yesterday",
        "Just checking if my return arrived.",
        false,
        true,
      ],
      [
        "Zara Khan",
        "ZK",
        "amber",
        "Stock availability",
        "Yesterday",
        "Please let me know when it's back.",
        false,
        false,
      ],
    ] satisfies [
      string,
      string,
      string,
      string,
      string,
      string,
      boolean,
      boolean,
    ][]
  ).map<Conversation>(
    (
      [name, initials, color, subject, time, message, unread, assigned],
      index,
    ) => ({
      id: index + 2,
      name,
      initials,
      color,
      subject,
      time,
      unread,
      assigned,
      messages: [{ author: "customer", text: message, time }],
    }),
  ),
];
