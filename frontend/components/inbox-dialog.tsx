"use client";

import type { ComponentProps } from "react";
import { DialogContent } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

// Keep the heading, close control and actions outside the scrolling body.
export function InboxDialogContent({
  className,
  ...props
}: ComponentProps<typeof DialogContent>) {
  return <DialogContent className={cn("inbox-dialog", className)} {...props} />;
}
