"use client";

import { useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { InboxDialogContent } from "@/components/inbox-dialog";
import {
  startDraft,
  TemplateBuilder,
  type Draft,
} from "@/components/whatsapp-template-builder";
import {
  TemplateStart,
  type Moment,
} from "@/components/whatsapp-template-start";
import { useBackLayer } from "@/components/use-back-layer";
import { Dialog } from "@/components/ui/dialog";
import type { Definition } from "@/lib/api";

/**
 * Makes a template: when it is sent, what it includes, then the wording.
 * An opened draft or copy goes straight to the wording.
 */
export function TemplateMaker({
  initial,
  freeName,
  onClose,
  ...builder
}: {
  initial?: Draft;
  /** A name no other template in this language has. */
  freeName: (definition: Partial<Definition>) => string;
  onClose: () => void;
} & Omit<
  ComponentProps<typeof TemplateBuilder>,
  "initial" | "onClose" | "leaveRef" | "onHold"
>) {
  const [draft, setDraft] = useState(initial);
  const [moment, setMoment] = useState<Moment | null>(null);
  // The builder asks before its changes are lost, whichever way someone leaves.
  const leave = useRef<(() => void) | null>(null);
  const back = () => {
    if (leave.current) leave.current();
    else if (moment) setMoment(null);
    else onClose();
  };
  const latest = useRef(back);
  useLayoutEffect(() => {
    latest.current = back;
  });
  // Back leaves by the address, unless there is a question to go back to or
  // something to lose. Always counts as open, so that it stays below the
  // dialogs inside.
  const [hold, setHold] = useState(false);
  const answered = !initial && !!(moment || draft);
  useBackLayer(answered || hold, () => latest.current(), true);
  return (
    <Dialog ownAddress open onOpenChange={(open) => !open && latest.current()}>
      <InboxDialogContent
        side="full"
        showCloseButton={false}
        className="safe-area gap-0"
      >
        {draft ? (
          <TemplateBuilder
            {...builder}
            initial={draft}
            leaveRef={leave}
            onHold={setHold}
            onClose={() => (initial ? onClose() : setDraft(undefined))}
          />
        ) : (
          <TemplateStart
            moment={moment}
            mediaHeaders={builder.mediaHeaders}
            onMoment={setMoment}
            onBack={back}
            onDefinition={(definition) =>
              setDraft(
                startDraft({ ...definition, name: freeName(definition) }),
              )
            }
          />
        )}
      </InboxDialogContent>
    </Dialog>
  );
}
