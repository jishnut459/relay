"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogTitle } from "@/components/ui/dialog";

export function MakerBar({
  title,
  disabled,
  onBack,
  children,
}: {
  title: string;
  disabled?: boolean;
  onBack: () => void;
  children?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // The control that opened this screen went with the one before.
    if (document.activeElement === document.body) heading.current?.focus();
  }, []);
  return (
    <header className="flex min-h-15 shrink-0 items-center gap-3 border-b bg-card px-4 py-2 max-sm:gap-1 max-sm:px-2">
      <Button variant="ghost" size="sm" disabled={disabled} onClick={onBack}>
        <ArrowLeft size={16} /> Back
      </Button>
      <DialogTitle
        ref={heading}
        tabIndex={-1}
        className="min-w-0 flex-1 text-base outline-none"
      >
        {title}
      </DialogTitle>
      {children}
    </header>
  );
}

/** The message beside its questions, or above them on a narrow screen. */
export function MakerBody({
  message,
  children,
}: {
  message: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-auto overscroll-contain bg-muted/30">
      <div className="mx-auto grid max-w-5xl grid-cols-1 items-start gap-6 p-4 md:grid-cols-[minmax(0,1fr)_20rem] md:gap-10 md:p-8">
        {message && (
          <div className="flex min-w-0 flex-col gap-3 md:sticky md:top-0 md:order-last md:h-[min(36rem,calc(100dvh-13rem))]">
            {message}
          </div>
        )}
        <div className="min-w-0 space-y-6">{children}</div>
      </div>
    </div>
  );
}
