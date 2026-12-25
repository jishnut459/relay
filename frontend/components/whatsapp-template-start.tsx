"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { InboxDialogContent } from "@/components/inbox-dialog";
import {
  TemplateCardChat,
  TemplatePhone,
} from "@/components/whatsapp-template-bubble";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Definition } from "@/lib/api";
import {
  starterGroups,
  starters,
  type Starter,
} from "@/lib/whatsapp-template-starters";

const preview = ({ definition }: Starter) => ({
  header: definition.header,
  body: definition.body ?? "",
  footer: definition.footer ?? "",
  buttons: definition.buttons,
  values: definition.examples ?? {},
});

export function TemplateStart({
  onChoose,
  onCancel,
}: {
  onChoose: (definition: Partial<Definition>) => void;
  onCancel: () => void;
}) {
  const [group, setGroup] = useState("");
  const [viewed, setViewed] = useState<Starter | null>(null);
  return (
    <section aria-labelledby="starting-point" className="space-y-4">
      {/* Stays in place while the cards scroll. */}
      <div className="z-15 -mx-2 space-y-4 bg-background px-2 py-3 sm:sticky sm:top-16 in-data-[screen=phone]:static!">
        <Button variant="outline" size="sm" onClick={onCancel}>
          Back to templates
        </Button>
        <div>
          <h1 id="starting-point" className="text-2xl font-semibold">
            Choose a starting point
          </h1>
          <p className="text-sm text-muted-foreground">
            This is what your customer will see. Highlighted words change for
            each customer.
          </p>
        </div>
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
        </div>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <li className="min-w-0">
          <Button
            variant="outline"
            className="h-full min-h-40 w-full flex-col gap-1 border-2 border-dashed p-4 whitespace-normal"
            onClick={() => onChoose({})}
          >
            <Plus className="size-8" />
            <span className="font-semibold">Start from blank</span>
            <span className="text-sm font-normal text-muted-foreground">
              Write your own message
            </span>
          </Button>
        </li>
        {starters
          .filter((item) => !group || item.group === group)
          .map((item) => (
            <li key={item.label} className="min-w-0">
              <Card className="relative h-full gap-0 overflow-hidden p-0 hover:border-foreground/30 hover:shadow-md">
                <div className="p-3">
                  <h2 className="font-semibold">
                    <button
                      type="button"
                      className="block w-full truncate text-left after:absolute after:inset-0 after:z-[1]"
                      onClick={() => setViewed(item)}
                    >
                      {item.label}
                    </button>
                  </h2>
                  <p className="text-xs text-muted-foreground">{item.group}</p>
                </div>
                <TemplateCardChat {...preview(item)} />
                <div className="relative z-10 mt-auto border-t p-3">
                  <Button
                    size="sm"
                    className="w-full"
                    onClick={() => onChoose(item.definition)}
                  >
                    Use this
                  </Button>
                </div>
              </Card>
            </li>
          ))}
      </ul>
      {viewed && (
        <Dialog open onOpenChange={(open) => !open && setViewed(null)}>
          <InboxDialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{viewed.label}</DialogTitle>
              <DialogDescription>{viewed.group}</DialogDescription>
            </DialogHeader>
            <div className="inbox-dialog-body">
              <TemplatePhone {...preview(viewed)} />
            </div>
            <Button onClick={() => onChoose(viewed.definition)}>
              Use this template
            </Button>
          </InboxDialogContent>
        </Dialog>
      )}
    </section>
  );
}
