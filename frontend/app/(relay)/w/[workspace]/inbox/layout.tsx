import type { ReactNode } from "react";
import { InboxScreen } from "@/components/screens";

/** Reads the open chat from the address, so the list stays in place. */
export default function InboxLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <InboxScreen />
      {children}
    </>
  );
}
