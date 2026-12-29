"use client";

import { Plus, X } from "lucide-react";
import { Field } from "@/components/whatsapp-template-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectItem } from "@/components/ui/select";
import type { TemplateButton } from "@/lib/api";
import { buttonOfType, linkFrom, linkParts } from "@/lib/template-editing";
import { buttonLimits } from "@/lib/whatsapp-template-checks";

const types: Record<TemplateButton["type"], string> = {
  QUICK_REPLY: "Custom",
  URL: "Visit website",
  PHONE_NUMBER: "Call phone number",
  COPY_CODE: "Copy offer code",
};

/** The buttons under a message: what each one says and does. */
export function ButtonRows({
  buttons,
  disabled,
  errorsOf,
  onChange,
}: {
  buttons: TemplateButton[];
  disabled: boolean;
  errorsOf: (field: string) => string[];
  onChange: (buttons: TemplateButton[]) => void;
}) {
  return (
    <>
      {buttons.map((button, index) => {
        const { link, changes } = linkParts(button.url);
        const update = (next: TemplateButton) =>
          onChange(buttons.map((item, i) => (i === index ? next : item)));
        const text = (
          field: string,
          label: string,
          value: string | undefined,
          change: (value: string) => Partial<TemplateButton>,
          props?: React.ComponentProps<typeof Input>,
        ) => (
          <Field
            label={label}
            required
            errors={errorsOf(`button.${index}.${field}`)}
          >
            {(control) => (
              <Input
                {...control}
                aria-required
                value={value ?? ""}
                disabled={disabled}
                onChange={(e) =>
                  update({ ...button, ...change(e.target.value) })
                }
                {...props}
              />
            )}
          </Field>
        );
        return (
          <div
            // Rows only leave from the list, and their fields hold no state.
            key={index}
            role="group"
            aria-label={`Button ${index + 1}`}
            className="relative grid gap-3 rounded-lg border p-3 pr-14 sm:grid-cols-2"
          >
            <Field
              label="Type of button"
              required
              errors={errorsOf(`button.${index}.type`)}
            >
              {(control) => (
                <Select
                  {...control}
                  className="w-full"
                  value={button.type}
                  disabled={disabled}
                  onValueChange={(type) =>
                    type !== button.type &&
                    update(buttonOfType(button, type as TemplateButton["type"]))
                  }
                >
                  {Object.entries(types).map(([type, label]) => (
                    <SelectItem
                      key={type}
                      value={type}
                      disabled={
                        type !== button.type &&
                        buttons.filter((item) => item.type === type).length >=
                          buttonLimits[type as TemplateButton["type"]]
                      }
                    >
                      {label}
                    </SelectItem>
                  ))}
                </Select>
              )}
            </Field>
            {button.type !== "COPY_CODE" &&
              text("text", "Button text", button.text, (text) => ({ text }), {
                maxLength: 40,
                placeholder: "Get help",
              })}
            {button.type === "URL" && (
              <>
                {text(
                  "url",
                  "Website link",
                  link,
                  (value) => ({ url: linkFrom(value.trim(), changes) }),
                  {
                    maxLength: 1990,
                    inputMode: "url",
                    placeholder: "https://example.com/",
                  },
                )}
                {changes &&
                  text(
                    "example",
                    "Sample of the ending",
                    button.example,
                    (example) => ({ example }),
                    { maxLength: 1024, placeholder: "1042" },
                  )}
                <label className="flex min-h-11 items-center gap-3 text-sm sm:col-span-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-neutral-900"
                    checked={changes}
                    disabled={disabled}
                    onChange={(e) =>
                      update({
                        ...button,
                        url: linkFrom(link, e.target.checked),
                      })
                    }
                  />
                  The end of the link changes for each customer
                </label>
              </>
            )}
            {button.type === "PHONE_NUMBER" &&
              text(
                "phone",
                "Phone number",
                button.phone_number,
                (phone_number) => ({ phone_number }),
                { type: "tel", maxLength: 21, placeholder: "+91…" },
              )}
            {button.type === "COPY_CODE" &&
              text(
                "example",
                "Sample code",
                button.example,
                (example) => ({ example }),
                { maxLength: 20, placeholder: "SAVE20" },
              )}
            <Button
              variant="ghost"
              size="icon"
              className="absolute top-2 right-2"
              aria-label={`Remove button ${index + 1}`}
              disabled={disabled}
              onClick={() => onChange(buttons.filter((_, i) => i !== index))}
            >
              <X size={16} />
            </Button>
          </div>
        );
      })}
      <Button
        variant="outline"
        disabled={disabled || buttons.length >= 10}
        onClick={() =>
          onChange([...buttons, { type: "QUICK_REPLY", text: "" }])
        }
      >
        <Plus size={16} /> Add button
      </Button>
    </>
  );
}
