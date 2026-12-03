export type Kind =
  "send" | "ask" | "choice" | "set" | "condition" | "handoff" | "end";
export type Step = {
  id: string;
  kind: Kind;
  text: string;
  x: number;
  y: number;
  variable: string;
  team: string;
  mode: string;
  choices: { id: string; label: string }[];
  checks: { kind: string; variable: string; value: string }[];
};
export type Graph = {
  trigger: string;
  keyword: string;
  start: string;
  variables: string[];
  nodes: Step[];
  edges: { from: string; port: string; to: string }[];
};
export const kinds: Record<Kind, string> = {
  send: "Send message",
  ask: "Ask for text",
  choice: "Show buttons or list",
  set: "Set variable",
  condition: "Condition",
  handoff: "Hand off to team",
  end: "End",
};
export const triggers = {
  welcome: "New or reopened chat",
  after_hours: "Outside business hours",
  keyword: "Exact keyword",
};
export const starters = [
  "Blank flow",
  "Welcome reply",
  "After-hours reply",
  "Keyword reply",
  "Support menu",
];
export function step(kind: Kind, text = "", x = 0, y = 0): Step {
  return {
    kind,
    text,
    x,
    y,
    id: crypto.randomUUID(),
    variable: "",
    team: "",
    mode: kind === "choice" ? "buttons" : "all",
    choices: [],
    checks: [],
  };
}
export function ports(node: Step) {
  if (node.kind === "condition") return ["yes", "no"];
  if (node.kind === "choice")
    return [...node.choices.map(({ id }) => id), "fallback"];
  return node.kind === "handoff" || node.kind === "end" ? [] : ["next"];
}
export function starter(name: string, team: string): Graph {
  const graph: Graph = {
    trigger: "welcome",
    keyword: "",
    start: "",
    variables: [],
    nodes: [],
    edges: [],
  };
  if (name === "Blank flow") return graph;
  if (name === "Keyword reply") {
    graph.trigger = "keyword";
    graph.keyword = "help";
  }
  if (name === "After-hours reply") graph.trigger = "after_hours";
  const end = step("end", "", 250, 0);
  if (name !== "Support menu") {
    const reply = step(
      "send",
      name === "After-hours reply"
        ? "We're closed right now. Leave us a message and we'll get back to you."
        : "Thanks for reaching out. How can we help?",
    );
    return {
      ...graph,
      start: reply.id,
      nodes: [reply, end],
      edges: [{ from: reply.id, port: "next", to: end.id }],
    };
  }
  const menu = step("choice", "How can we help?");
  menu.choices = [
    { id: "hours", label: "Opening hours" },
    { id: "team", label: "Talk to the team" },
  ];
  const hours = step("send", "We're open Monday through Friday.", 250, 0);
  const handoff = step("handoff", "", 250, 120);
  handoff.team = team;
  return {
    ...graph,
    start: menu.id,
    nodes: [menu, hours, handoff],
    edges: [
      { from: menu.id, port: "hours", to: hours.id },
      { from: menu.id, port: "team", to: handoff.id },
      { from: menu.id, port: "fallback", to: handoff.id },
      { from: hours.id, port: "next", to: menu.id },
    ],
  };
}
export function block(name: string, team: string, variables: string[]): Graph {
  if (name === "FAQ menu") return starter("Support menu", team);
  const ask = step("ask", "What's your reference number?");
  let reference = "reference";
  for (let suffix = 2; variables.includes(reference); suffix++)
    reference = "reference_" + suffix;
  ask.variable = reference;
  const reply = step(
    "send",
    "Thanks. Your reference is {{" + reference + "|unavailable}}.",
    250,
    0,
  );
  const end = step("end", "", 500, 0);
  return {
    trigger: "welcome",
    keyword: "",
    start: ask.id,
    variables: [reference],
    nodes: [ask, reply, end],
    edges: [
      { from: ask.id, port: "next", to: reply.id },
      { from: reply.id, port: "next", to: end.id },
    ],
  };
}
