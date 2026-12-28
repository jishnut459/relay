import type { ReactNode } from "react";
import { WorkspaceSettings } from "@/components/workspace-settings";

/** Shows every section itself, so unsaved input survives switching. */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <WorkspaceSettings />
      {children}
    </>
  );
}
