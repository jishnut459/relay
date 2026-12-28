import type { ReactNode } from "react";
import { RelayApp } from "@/components/relay-app";

/** Holds the session, so moving between screens does not load it again. */
export default function RelayLayout({ children }: { children: ReactNode }) {
  return <RelayApp>{children}</RelayApp>;
}
