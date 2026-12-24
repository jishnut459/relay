"use client";

import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Definition, TemplateButton } from "@/lib/api";
import { desktopHidden, isDynamicLink } from "@/lib/whatsapp-template-checks";

const kinds = [
  { type: "QUICK_REPLY", add: "Add quick reply", name: "Quick reply", max: 10 },
  { type: "URL", add: "Add website", name: "Website", max: 2 },
  { type: "PHONE_NUMBER", add: "Add call", name: "Call", max: 1 },
  { type: "COPY_CODE", add: "Add copy code", name: "Copy code", max: 1 },
] as const;

export function TemplateButtons({
  buttons,
  category,
  disabled,
  onChange,
}: {
  buttons: TemplateButton[];
  category: Definition["category"];
  disabled: boolean;
  onChange: (buttons: TemplateButton[]) => void;
}) {
  const update = (index: number, change: Partial<TemplateButton>) =>
    onChange(buttons.map((b, i) => (i === index ? { ...b, ...change } : b)));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {kinds.map((kind) => (
          <Button
            key={kind.type}
            type="button"
            variant="outline"
            size="sm"
            disabled={
              disabled ||
              buttons.length >= 10 ||
              buttons.filter((b) => b.type === kind.type).length >= kind.max ||
              (kind.type === "COPY_CODE" && category !== "MARKETING")
            }
            onClick={() => onChange([...buttons, { type: kind.type }])}
          >
            {kind.add}
          </Button>
        ))}
      </div>
      {category !== "MARKETING" && (
        <p className="text-xs text-muted-foreground">
          Copy code buttons are for Marketing templates.
        </p>
      )}
      {buttons.map((button, index) => {
        const name = `Button ${index + 1}`;
        const field = (
          label: string,
          key: "text" | "url" | "phone_number" | "example",
          maxLength: number,
          placeholder = "",
        ) => (
          <label className="block min-w-0 space-y-1 text-sm">
            <span>{label}</span>
            <Input
              value={button[key] ?? ""}
              maxLength={maxLength}
              placeholder={placeholder}
              disabled={disabled}
              onChange={(e) => update(index, { [key]: e.target.value })}
            />
          </label>
        );
        return (
          <fieldset key={index} className="rounded-lg border p-3">
            <legend className="px-1 text-xs text-muted-foreground">
              {kinds.find((kind) => kind.type === button.type)?.name}
            </legend>
            <div className="flex items-end gap-2">
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
                {button.type !== "COPY_CODE" &&
                  field(`${name} label`, "text", 40)}
                {button.type === "URL" &&
                  field(
                    `${name} link`,
                    "url",
                    2000,
                    "https://example.com/{{1}}",
                  )}
                {isDynamicLink(button) &&
                  field(`${name} link example`, "example", 1024)}
                {button.type === "PHONE_NUMBER" &&
                  field(`${name} phone number`, "phone_number", 21, "+91…")}
                {button.type === "COPY_CODE" &&
                  field("Sample coupon code", "example", 20)}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove ${name.toLowerCase()}`}
                disabled={disabled}
                onClick={() => onChange(buttons.filter((_, i) => i !== index))}
              >
                <Trash2 size={16} />
              </Button>
            </div>
          </fieldset>
        );
      })}
      {desktopHidden(buttons) && (
        <p className="text-xs text-muted-foreground">
          These buttons will not show on WhatsApp desktop.
        </p>
      )}
    </div>
  );
}
