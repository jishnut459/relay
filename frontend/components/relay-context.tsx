"use client";

import { createContext, useContext } from "react";
import type { useDrafts } from "@/components/use-drafts";
import type { Connection, Member, User, Workspace } from "@/lib/api";
import type { Screen } from "@/lib/screens";

export type Run = (fn: () => Promise<void>) => Promise<void>;

/** What the frame around the screens shares with them. */
export type RelayValue = {
  user: User;
  workspace: Workspace;
  base: string;
  connection: Connection | null;
  members: Member[];
  revision: number;
  busy: boolean;
  run: Run;
  /** Reloads the workspace, its connection and its members. */
  refresh: () => Promise<void>;
  /** The address of a screen in this workspace. */
  pathTo: (screen: Screen) => string;
  open: (screen: Screen) => void;
  draftStore: ReturnType<typeof useDrafts>;
  /** The chat that shows the last setup steps. */
  onboardingConversation: string;
  /** The chat that setup opens, until the person goes to another screen. */
  openingConversation: string;
  startConversation: (id: string) => void;
  setChatOpen: (open: boolean) => void;
};

export const RelayContext = createContext<RelayValue | null>(null);

export function useRelay() {
  const value = useContext(RelayContext);
  if (!value) throw new Error("This screen needs the Relay frame around it.");
  return value;
}
