import type { ReactNode } from "react";

// WhatsApp's *bold*, _italic_ and ~strikethrough~. Markers only count at word
// edges, so variable names with underscores are left alone.
const marked = /((?<![\w{])(?:\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)(?![\w}]))/g;

export function formatted(text: string): ReactNode[] {
  return text.split(marked).map((part, index) => {
    if (index % 2 === 0) return part;
    const inner = part.slice(1, -1);
    if (part[0] === "*") return <strong key={index}>{inner}</strong>;
    if (part[0] === "_") return <em key={index}>{inner}</em>;
    return <s key={index}>{inner}</s>;
  });
}
