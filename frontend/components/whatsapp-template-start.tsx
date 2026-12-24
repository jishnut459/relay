"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Definition } from "@/lib/api";
import { starterGroups, starters } from "@/lib/whatsapp-template-starters";

export function TemplateStart({
  onChoose,
  onCancel,
}: {
  onChoose: (definition: Partial<Definition>) => void;
  onCancel: () => void;
}) {
  const [group, setGroup] = useState("");
  const card =
    "h-auto min-h-32 w-full min-w-0 flex-col items-start justify-start gap-2 whitespace-normal p-4 text-left";
  return (
    <section aria-label="Choose a starting point" className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {["", ...starterGroups].map((item) => (
          <Button
            key={item}
            size="sm"
            variant={group === item ? "default" : "outline"}
            aria-pressed={group === item}
            onClick={() => setGroup(item)}
          >
            {item || "All"}
          </Button>
        ))}
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto"
          onClick={onCancel}
        >
          Back to templates
        </Button>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <li className="min-w-0">
          <Button
            variant="outline"
            className={card}
            onClick={() => onChoose({})}
          >
            <span className="font-semibold">Start blank</span>
            <span className="text-sm font-normal text-muted-foreground">
              Write your own message.
            </span>
          </Button>
        </li>
        {starters
          .filter((item) => !group || item.group === group)
          .map((item) => (
            <li key={item.label} className="min-w-0">
              <Button
                variant="outline"
                className={card}
                onClick={() => onChoose(item.definition)}
              >
                <span className="font-semibold">{item.label}</span>
                <span className="text-xs font-normal text-muted-foreground">
                  {item.group}
                </span>
                <span className="line-clamp-3 text-sm font-normal">
                  {item.definition.body}
                </span>
              </Button>
            </li>
          ))}
      </ul>
    </section>
  );
}
