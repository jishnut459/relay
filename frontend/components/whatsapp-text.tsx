import { Fragment, type ReactNode } from "react";

// WhatsApp's *bold*, _italic_ and ~strikethrough~. Markers only count at word
// edges, so variable names with underscores are left alone.
const marked = /((?<![\w{])(?:\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)(?![\w}]))/g;

// Invisible markers around a filled-in value, so it can be highlighted even
// inside *bold* text.
export const highlight = (value: string) => `\u0001${value}\u0002`;

function marks(text: string): ReactNode {
  return text.split(/\u0001([^\u0002]*)\u0002/g).map((part, index) =>
    index % 2 ? (
      <mark key={index} className="rounded-sm bg-amber-100 px-0.5 text-inherit">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

export function formatted(text: string): ReactNode[] {
  return text.split(marked).map((part, index) => {
    if (index % 2 === 0) return <Fragment key={index}>{marks(part)}</Fragment>;
    const inner = marks(part.slice(1, -1));
    if (part[0] === "*") return <strong key={index}>{inner}</strong>;
    if (part[0] === "_") return <em key={index}>{inner}</em>;
    return <s key={index}>{inner}</s>;
  });
}
