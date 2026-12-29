"use client";

import * as React from "react";
import { Select as SelectPrimitive } from "@base-ui/react/select";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils";

type SelectProps = {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  name?: string;
  disabled?: boolean;
  /** A change is being saved. Unlike `disabled`, this keeps the focus. */
  readOnly?: boolean;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  className?: string;
  children: React.ReactNode;
  /** Shown until something is picked. */
  placeholder?: string;
};

function Select({
  value,
  defaultValue = "",
  onValueChange,
  name,
  disabled,
  readOnly,
  className,
  children,
  placeholder,
  ...props
}: SelectProps) {
  const [localValue, setLocalValue] = React.useState(defaultValue);
  const selected = value ?? localValue;
  const items =
    React.Children.map(children, (child) =>
      React.isValidElement<{ value: string; children: React.ReactNode }>(
        child,
      ) && child.type === SelectItem
        ? { value: child.props.value, label: child.props.children }
        : null,
    ) ?? [];
  return (
    <>
      {name && (
        <input type="hidden" name={name} value={selected} disabled={disabled} />
      )}
      <SelectPrimitive.Root
        value={selected}
        items={items}
        modal={false}
        disabled={disabled}
        readOnly={readOnly}
        onValueChange={(next) => {
          if (next !== null) {
            setLocalValue(next);
            onValueChange?.(next);
          }
        }}
      >
        <SelectPrimitive.Trigger
          {...props}
          data-slot="select-trigger"
          className={cn(
            "inline-flex h-10 min-w-0 max-w-full items-center justify-between gap-2 rounded-md border border-input bg-white px-3 py-2 text-sm shadow-xs motion-safe:transition-colors hover:bg-accent/40 aria-invalid:border-destructive disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 [&>span]:truncate",
            className,
          )}
        >
          {placeholder && !selected ? (
            <span className="text-muted-foreground">{placeholder}</span>
          ) : (
            <SelectPrimitive.Value />
          )}
          <SelectPrimitive.Icon>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
          </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>
        <SelectPrimitive.Portal>
          <SelectPrimitive.Positioner
            sideOffset={6}
            alignItemWithTrigger={false}
            className="z-60"
          >
            <SelectPrimitive.Popup
              data-slot="select-content"
              className="z-60 min-w-[var(--anchor-width)] max-w-[calc(100vw-2rem)] max-h-[var(--available-height)] overflow-y-auto rounded-lg border bg-white p-1 text-foreground shadow-lg data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
            >
              <SelectPrimitive.ScrollUpArrow className="flex justify-center py-1">
                <ChevronUp className="size-4" />
              </SelectPrimitive.ScrollUpArrow>
              {readOnly && (
                <p className="px-3 py-2 text-xs text-muted-foreground">
                  Saving…
                </p>
              )}
              <SelectPrimitive.List className={cn(readOnly && "opacity-50")}>
                {children}
              </SelectPrimitive.List>
              <SelectPrimitive.ScrollDownArrow className="flex justify-center py-1">
                <ChevronDown className="size-4" />
              </SelectPrimitive.ScrollDownArrow>
            </SelectPrimitive.Popup>
          </SelectPrimitive.Positioner>
        </SelectPrimitive.Portal>
      </SelectPrimitive.Root>
    </>
  );
}

function SelectItem({
  value,
  children,
  ...props
}: Omit<React.ComponentProps<typeof SelectPrimitive.Item>, "value"> & {
  value: string;
}) {
  return (
    <SelectPrimitive.Item
      {...props}
      value={value}
      className="relative flex cursor-pointer select-none items-center rounded-md py-2 pr-8 pl-3 text-sm outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&>span]:truncate"
    >
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator className="absolute right-2">
        <Check className="size-4 text-primary" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  );
}

export { Select, SelectItem };
