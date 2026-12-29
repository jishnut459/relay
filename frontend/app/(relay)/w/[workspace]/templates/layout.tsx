import type { ReactNode } from "react";
import { AutomationsScreen } from "@/components/screens";

/** Reads the open template from the address, so the list stays in place. */
export default function TemplatesLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AutomationsScreen view="templates" />
      {children}
    </>
  );
}
