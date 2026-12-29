"use client";

import { useEffect, useRef } from "react";
import { TemplatePhone } from "@/components/whatsapp-template-bubble";
import {
  MakerBar,
  MakerBody,
} from "@/components/whatsapp-template-maker-parts";
import { Button } from "@/components/ui/button";
import { useScreen } from "@/components/use-screen";
import type { Definition } from "@/lib/api";
import {
  starterDefinition,
  starterGroups,
  starters,
  type Starter,
} from "@/lib/whatsapp-template-starters";

/** Ready-made templates to start from, with the chosen one on a phone. */
export function TemplateStart({
  starter,
  mediaHeaders,
  onStarter,
  onDefinition,
  onBack,
}: {
  /** The one chosen before, for someone who comes back to the list. */
  starter?: Starter;
  mediaHeaders: boolean;
  onStarter: (starter: Starter) => void;
  onDefinition: (definition: Partial<Definition>) => void;
  onBack: () => void;
}) {
  const phone = useScreen() === "phone";
  const shown = starter ?? starters[0];
  const definition = starterDefinition(shown, mediaHeaders);
  const chosen = useRef<HTMLButtonElement>(null);
  const returned = useRef(!!starter);
  useEffect(() => {
    if (!returned.current) return;
    // After a closing dialog has given up the focus.
    const frame = requestAnimationFrame(() => chosen.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <>
      <MakerBar title="Create template" onBack={onBack}>
        <Button variant="ghost" onClick={() => onDefinition({})}>
          Start from blank
        </Button>
      </MakerBar>
      <MakerBody
        message={
          !phone && (
            <TemplatePhone
              fill
              headerFormat={definition.header_format}
              body={definition.body!}
              footer={definition.footer!}
              buttons={definition.buttons}
              values={definition.examples!}
            />
          )
        }
      >
        <div className="space-y-1">
          <h2 className="text-2xl font-semibold tracking-tight">
            Choose a template to start from
          </h2>
          <p className="text-muted-foreground">
            You can change everything next.
          </p>
        </div>
        {starterGroups.map((group) => (
          <section key={group} aria-label={group} className="space-y-2">
            <h3 className="text-sm font-semibold text-muted-foreground">
              {group}
            </h3>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {starters
                .filter((item) => item.group === group)
                .map((item) => (
                  <Button
                    key={item.label}
                    ref={item === shown ? chosen : undefined}
                    variant="outline"
                    className="h-auto min-h-12 justify-start text-left whitespace-normal aria-pressed:border-foreground aria-pressed:ring-1 aria-pressed:ring-foreground"
                    aria-pressed={phone ? undefined : item === shown}
                    onClick={() => {
                      onStarter(item);
                      // A phone has no room for the message beside the names.
                      if (phone)
                        onDefinition(starterDefinition(item, mediaHeaders));
                    }}
                  >
                    {item.label}
                  </Button>
                ))}
            </div>
          </section>
        ))}
      </MakerBody>
      {!phone && (
        <div className="flex shrink-0 justify-end border-t bg-card px-4 py-3">
          <Button
            onClick={() => {
              onStarter(shown);
              onDefinition(definition);
            }}
          >
            Use this template
          </Button>
        </div>
      )}
    </>
  );
}
