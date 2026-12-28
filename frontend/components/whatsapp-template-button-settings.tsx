"use client";

import { InboxDialogContent } from "@/components/inbox-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectItem } from "@/components/ui/select";
import type { Definition, TemplateButton } from "@/lib/api";
import { buttonOfType, linkFrom, linkParts } from "@/lib/template-editing";

const types: Record<TemplateButton["type"], { label: string; most: number }> = {
  QUICK_REPLY: { label: "Send a reply", most: 10 },
  URL: { label: "Open a website", most: 2 },
  PHONE_NUMBER: { label: "Call a number", most: 1 },
  COPY_CODE: { label: "Copy an offer code", most: 1 },
};

/** What one button of the message says and does. */
export function ButtonSettings({
  buttons,
  index,
  category,
  onChange,
  onClose,
}: {
  buttons: TemplateButton[];
  index: number;
  category: Definition["category"];
  onChange: (buttons: TemplateButton[]) => void;
  onClose: () => void;
}) {
  const button = buttons[index];
  const { link, changes } = linkParts(button.url);
  const update = (next: TemplateButton) =>
    onChange(buttons.map((item, i) => (i === index ? next : item)));
  const field = (
    label: string,
    value: string,
    maxLength: number,
    change: (value: string) => Partial<TemplateButton>,
    props?: React.ComponentProps<typeof Input>,
  ) => (
    <label className="block space-y-1 text-sm">
      <span>{label}</span>
      <Input
        value={value}
        maxLength={maxLength}
        onChange={(e) => update({ ...button, ...change(e.target.value) })}
        {...props}
      />
    </label>
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <InboxDialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Button</DialogTitle>
          <DialogDescription>
            What it says, and what happens when a customer presses it.
          </DialogDescription>
        </DialogHeader>
        <form
          className="inbox-dialog-body space-y-4 p-1"
          id="button-settings"
          onSubmit={(event) => {
            event.preventDefault();
            onClose();
          }}
        >
          <div className="space-y-1 text-sm">
            <label htmlFor="button-type">When pressed</label>
            <Select
              id="button-type"
              className="w-full"
              value={button.type}
              onValueChange={(type) =>
                update(buttonOfType(button, type as TemplateButton["type"]))
              }
            >
              {Object.entries(types).map(([type, { label, most }]) => (
                <SelectItem
                  key={type}
                  value={type}
                  disabled={
                    type !== button.type &&
                    (buttons.filter((item) => item.type === type).length >=
                      most ||
                      (type === "COPY_CODE" && category !== "MARKETING"))
                  }
                >
                  {label}
                </SelectItem>
              ))}
            </Select>
            {category !== "MARKETING" && (
              <p className="text-xs text-muted-foreground">
                Offer codes are for Marketing templates.
              </p>
            )}
          </div>
          {button.type !== "COPY_CODE" &&
            field("Button text", button.text ?? "", 40, (text) => ({ text }))}
          {button.type === "URL" && (
            <>
              {field(
                "Link",
                link,
                1990,
                (value) => ({ url: linkFrom(value.trim(), changes) }),
                { inputMode: "url", placeholder: "https://example.com/" },
              )}
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-neutral-900"
                  checked={changes}
                  onChange={(e) =>
                    update({ ...button, url: linkFrom(link, e.target.checked) })
                  }
                />
                The end of the link changes for each customer
              </label>
              {changes &&
                field(
                  "Example of the ending",
                  button.example ?? "",
                  1024,
                  (example) => ({ example }),
                  { placeholder: "1042" },
                )}
            </>
          )}
          {button.type === "PHONE_NUMBER" &&
            field(
              "Phone number with country code",
              button.phone_number ?? "",
              21,
              (phone_number) => ({ phone_number }),
              { type: "tel", placeholder: "+91…" },
            )}
          {button.type === "COPY_CODE" &&
            field("Example code", button.example ?? "", 20, (example) => ({
              example,
            }))}
        </form>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              onClose();
              onChange(buttons.filter((_, i) => i !== index));
            }}
          >
            Remove button
          </Button>
          <Button type="submit" form="button-settings">
            Done
          </Button>
        </DialogFooter>
      </InboxDialogContent>
    </Dialog>
  );
}
