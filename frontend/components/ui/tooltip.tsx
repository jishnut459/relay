"use client";

import * as React from "react";
import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip";

function TooltipProvider({ children }: { children: React.ReactNode }) {
  return (
    <TooltipPrimitive.Provider delay={200}>
      {children}
    </TooltipPrimitive.Provider>
  );
}

function Tooltip({
  children,
  content,
  side = "top",
  disabled = false,
}: {
  children: React.ReactElement;
  content: React.ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  disabled?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);
  return (
    <TooltipPrimitive.Root open={!disabled && open} onOpenChange={setOpen}>
      <TooltipPrimitive.Trigger render={children} />
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Positioner
          side={side}
          sideOffset={8}
          className="z-70"
        >
          <TooltipPrimitive.Popup className="z-70 max-w-[calc(100vw-2rem)] rounded-md bg-foreground px-3 py-1.5 text-xs text-white shadow-md break-words ">
            {content}
          </TooltipPrimitive.Popup>
        </TooltipPrimitive.Positioner>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

export { Tooltip, TooltipProvider };
