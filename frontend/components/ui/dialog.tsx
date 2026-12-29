"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { XIcon } from "lucide-react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";

import { Button } from "@/components/ui/button";
import { useBackLayer } from "@/components/use-back-layer";
import { useScreen } from "@/components/use-screen";

function Dialog({
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  actionsRef,
  ownAddress = false,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root> & {
  /** The dialog has its own address, so Back leaves it without a layer. */
  ownAddress?: boolean;
}) {
  const [ownOpen, setOwnOpen] = React.useState(defaultOpen);
  const open = controlledOpen ?? ownOpen;
  const ownActions = React.useRef<DialogPrimitive.Root.Actions | null>(null);
  const actions = actionsRef ?? ownActions;
  const screen = useScreen();
  useBackLayer(
    open && !ownAddress && screen === "phone",
    () => actions.current?.close(),
    open,
  );
  return (
    <DialogPrimitive.Root
      data-slot="dialog"
      open={controlledOpen}
      defaultOpen={defaultOpen}
      onOpenChange={(next, details) => {
        onOpenChange?.(next, details);
        if (!details.isCanceled) setOwnOpen(next);
      }}
      actionsRef={actions}
      {...props}
    />
  );
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Backdrop>) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-black/50 data-ending-style:animate-out data-ending-style:fade-out-0 data-starting-style:animate-in data-starting-style:fade-in-0",
        className,
      )}
      {...props}
    />
  );
}

const safeBottom = "pb-[calc(1rem+env(safe-area-inset-bottom))]";
const safeRight = "pr-[calc(1rem+env(safe-area-inset-right))]";
const safeLeft = "pl-[calc(1rem+env(safe-area-inset-left))]";
const safeTop = "pt-[calc(1rem+env(safe-area-inset-top))]";

/** Where a dialog sits. Side panels and sheets slide in from their edge. */
const sides = {
  center:
    "top-[50%] left-[50%] w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] rounded-lg border duration-200 data-ending-style:animate-out data-ending-style:fade-out-0 data-ending-style:zoom-out-95 data-starting-style:animate-in data-starting-style:fade-in-0 data-starting-style:zoom-in-95 sm:max-w-lg sm:p-6",
  right: cn(
    safeTop,
    safeRight,
    safeBottom,
    "inset-y-0 right-0 w-[340px] max-w-full border-l transition-transform duration-200 data-ending-style:translate-x-full data-starting-style:translate-x-full",
  ),
  bottom: cn(
    safeRight,
    safeBottom,
    safeLeft,
    "inset-x-0 bottom-0 max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-t-2xl border-t transition-transform duration-200 data-ending-style:translate-y-full data-starting-style:translate-y-full",
  ),
  full: cn(
    safeTop,
    safeRight,
    safeBottom,
    safeLeft,
    "inset-0 transition-transform duration-200 data-ending-style:translate-y-full data-starting-style:translate-y-full",
  ),
};

function DialogContent({
  className,
  children,
  side = "center",
  showCloseButton = true,
  finalFocus,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Popup> & {
  side?: keyof typeof sides;
  showCloseButton?: boolean;
}) {
  const opener = React.useRef<HTMLElement | null>(null);
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        data-side={side}
        initialFocus={() => {
          const active = document.activeElement;
          opener.current =
            active instanceof HTMLElement && active !== document.body
              ? active
              : null;
          return true;
        }}
        finalFocus={
          finalFocus ??
          (() => (opener.current?.isConnected ? opener.current : true))
        }
        className={cn(
          "fixed z-50 grid gap-4 bg-background p-4 shadow-lg outline-none",
          sides[side],
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            className="absolute top-4 right-4 grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent disabled:pointer-events-none max-md:size-11 [&_svg]:pointer-events-none [&_svg]:size-4"
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
    </DialogPortal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2 text-left", className)}
      {...props}
    />
  );
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean;
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className,
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close
          render={<Button variant="outline">Close</Button>}
        />
      )}
    </div>
  );
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-lg leading-none font-semibold", className)}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
