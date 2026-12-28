"use client";

import { useEffect, useRef } from "react";
import {
  TemplateMessage,
  TemplatePhone,
} from "@/components/whatsapp-template-bubble";
import {
  MakerBar,
  MakerBody,
} from "@/components/whatsapp-template-maker-parts";
import { Button } from "@/components/ui/button";
import { useScreen } from "@/components/use-screen";
import type { Definition } from "@/lib/api";
import {
  firstTicks,
  starterDefinition,
  starterGroups,
  starters,
  type Starter,
} from "@/lib/whatsapp-template-starters";

/** The moment someone chose, and what its message should include. */
export type Moment = { starter: Starter; ticks: string[] };

/** The two questions before a message is written: when, and what about. */
export function TemplateStart({
  moment,
  mediaHeaders,
  onMoment,
  onDefinition,
  onBack,
}: {
  moment: Moment | null;
  mediaHeaders: boolean;
  onMoment: (moment: Moment) => void;
  onDefinition: (definition: Partial<Definition>) => void;
  onBack: () => void;
}) {
  const phone = useScreen() === "phone";
  const starter = moment?.starter;
  const definition = moment && starterDefinition(moment.starter, moment.ticks);
  const preview = {
    headerFormat: definition?.header_format,
    body: definition?.body ?? "",
    footer: definition?.footer ?? "",
    buttons: definition?.buttons,
    values: definition?.examples ?? {},
  };

  // Each question replaces the last, so the focus moves to it.
  const heading = useRef<HTMLHeadingElement>(null);
  const label = starter?.label;
  const asked = useRef(label);
  useEffect(() => {
    if (asked.current !== label)
      heading.current?.focus({ preventScroll: true });
    asked.current = label;
  }, [label]);

  return (
    <>
      <MakerBar title="New template" onBack={onBack}>
        {!moment && (
          <Button variant="ghost" onClick={() => onDefinition({})}>
            Start from blank
          </Button>
        )}
      </MakerBar>
      <MakerBody
        // Each question opens at its top.
        key={label}
        message={
          phone ? (
            moment && <TemplateMessage {...preview} />
          ) : (
            <TemplatePhone fill {...preview} />
          )
        }
      >
        <div className="space-y-1">
          <h2
            ref={heading}
            tabIndex={-1}
            className="text-2xl font-semibold tracking-tight outline-none"
          >
            {moment ? "What should it include?" : "When will you send this?"}
          </h2>
          <p className="text-muted-foreground">
            {moment
              ? `${moment.starter.label}. The message changes as you choose.`
              : "Pick the moment. Relay writes the message for you."}
          </p>
        </div>
        {moment ? (
          <fieldset className="grid max-w-md gap-2">
            <legend className="sr-only">What should it include?</legend>
            {moment.starter.ticks
              .filter((tick) => mediaHeaders || !tick.file)
              .map((tick) => (
                <label
                  key={tick.key}
                  className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border bg-card px-4 py-2 hover:border-foreground/30"
                >
                  <input
                    type="checkbox"
                    className="size-4 accent-neutral-900"
                    checked={moment.ticks.includes(tick.key)}
                    onChange={(e) =>
                      onMoment({
                        ...moment,
                        ticks: e.target.checked
                          ? [...moment.ticks, tick.key]
                          : moment.ticks.filter((key) => key !== tick.key),
                      })
                    }
                  />
                  {tick.label}
                </label>
              ))}
          </fieldset>
        ) : (
          starterGroups.map((group) => (
            <section key={group} aria-label={group} className="space-y-2">
              <h3 className="text-sm font-semibold text-muted-foreground">
                {group}
              </h3>
              <div className="flex flex-wrap gap-2">
                {starters
                  .filter((item) => item.group === group)
                  .map((item) => (
                    <Button
                      key={item.label}
                      variant="outline"
                      className="h-11"
                      onClick={() =>
                        onMoment({ starter: item, ticks: firstTicks(item) })
                      }
                    >
                      {item.label}
                    </Button>
                  ))}
              </div>
            </section>
          ))
        )}
      </MakerBody>
      {definition && (
        <div className="flex shrink-0 justify-end border-t bg-card px-4 py-3">
          <Button
            className="max-sm:flex-1"
            onClick={() => onDefinition(definition)}
          >
            Next: check the wording
          </Button>
        </div>
      )}
    </>
  );
}
