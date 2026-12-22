"use client";

import { useState } from "react";
import {
  Bell,
  Headset,
  LogOut,
  MessageCircle,
  Settings,
  PanelLeftOpen,
} from "lucide-react";
import { InboxDialogContent } from "@/components/inbox-dialog";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { WhatsAppIcon } from "@/components/ui/whatsapp-icon";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogClose,
} from "@/components/ui/dialog";
import { DropdownMenu } from "@/components/ui/overlays";
import {
  AvailabilityItems,
  OfflineDialog,
  type AvailabilityChange,
} from "@/components/availability-menu";
import type { Member, User } from "@/lib/api";

export function WorkspaceHeader({
  user,
  role,
  live,
  connected,
  simulated,
  busy,
  onSettings,
  onInbox,
  onSignOut,
  onExpandNavigation,
  member,
  timezone,
  onAvailability,
  onAccountOpen,
}: {
  user: User;
  role?: string;
  live: boolean;
  connected: boolean;
  simulated: boolean;
  busy: boolean;
  onSettings: () => void;
  onInbox: () => void;
  onSignOut: () => void;
  onExpandNavigation?: () => void;
  member?: Member;
  timezone?: string;
  onAvailability: (change: AvailabilityChange) => void;
  onAccountOpen: () => void;
}) {
  const [offlineOpen, setOfflineOpen] = useState(false);
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  return (
    <header className="app-topbar">
      <div className="brand flex items-center gap-2.5">
        {onExpandNavigation && (
          <Button
            className="mobile-inbox-menu"
            variant="ghost"
            size="icon"
            aria-label="Expand navigation"
            aria-expanded={false}
            onClick={onExpandNavigation}
          >
            <PanelLeftOpen size={20} />
          </Button>
        )}
        <span className="brand-mark">
          <MessageCircle size={21} strokeWidth={2.5} />
        </span>
        <span className="font-bold text-xl tracking-tight">
          Relay<span className="text-primary">.</span>
        </span>
      </div>
      <div className="topbar-account">
        <Tooltip
          content={
            connected
              ? `${simulated ? "Simulated" : "Meta"} WhatsApp connected`
              : "Connect WhatsApp in Workspace settings"
          }
          side="bottom"
        >
          <button
            className="connection-summary"
            aria-label="Manage WhatsApp connection"
            onClick={onSettings}
          >
            <WhatsAppIcon size={17} />
            <span>
              WhatsApp{" "}
              <strong>{connected ? "Connected" : "Disconnected"}</strong>
            </span>
            <i className={connected ? "bg-emerald-500" : "bg-amber-400"} />
          </button>
        </Tooltip>
        <Dialog open={updatesOpen} onOpenChange={setUpdatesOpen}>
          <Tooltip
            content="Workspace updates"
            side="bottom"
            disabled={updatesOpen}
          >
            <DialogTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Workspace updates"
                >
                  <Bell size={19} />
                </Button>
              }
            />
          </Tooltip>
          <InboxDialogContent>
            <DialogHeader>
              <DialogTitle>Workspace updates</DialogTitle>
              <DialogDescription>
                {live
                  ? "Live updates are connected."
                  : "Reconnecting to live updates…"}
              </DialogDescription>
            </DialogHeader>
            <p className="inbox-dialog-body text-sm text-muted-foreground">
              New messages, assignments and conversation changes appear in your
              inbox automatically.
            </p>
            <DialogClose
              render={<Button onClick={onInbox}>Open Team Inbox</Button>}
            />
          </InboxDialogContent>
        </Dialog>
        <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
          <Tooltip content="Inbox help" side="bottom" disabled={helpOpen}>
            <DialogTrigger
              render={
                <Button variant="ghost" size="icon" aria-label="Inbox help">
                  <Headset size={19} />
                </Button>
              }
            />
          </Tooltip>
          <InboxDialogContent>
            <DialogHeader>
              <DialogTitle>Inbox help</DialogTitle>
              <DialogDescription>
                Everything your team needs for a helpful conversation.
              </DialogDescription>
            </DialogHeader>
            <ol className="inbox-dialog-body space-y-4 text-sm list-decimal pl-5 text-muted-foreground">
              <li>
                Choose a conversation, then assign a teammate or take it over
                yourself.
              </li>
              <li>
                Send a reply or switch to a private note to leave context for
                your team.
              </li>
              <li>
                Add tags to organize the conversation. Close it when you have
                helped the customer.
              </li>
            </ol>
          </InboxDialogContent>
        </Dialog>
        <Tooltip content="Workspace settings" side="bottom">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open workspace settings"
            onClick={onSettings}
          >
            <Settings size={19} />
          </Button>
        </Tooltip>
        <DropdownMenu.Root onOpenChange={(open) => open && onAccountOpen()}>
          <DropdownMenu.Trigger
            render={
              <button
                className="account-menu-trigger"
                aria-label="Account menu"
              >
                <span
                  className="account-avatar"
                  role="img"
                  aria-label={`Signed in as ${user.email}`}
                >
                  {user.email.slice(0, 2).toUpperCase()}
                </span>
                <i
                  className={`account-status ${member?.available ? "bg-emerald-500" : "bg-slate-400"}`}
                />
              </button>
            }
          />
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              sideOffset={10}
              align="end"
              className="z-60 w-64 max-w-[calc(100vw-2rem)] rounded-xl border bg-white p-1.5 shadow-lg"
            >
              <DropdownMenu.Group>
                <DropdownMenu.Label className="p-3">
                  <p className="text-xs font-semibold break-all">
                    {user.email}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground capitalize">
                    {role || "Your account"}
                  </p>
                </DropdownMenu.Label>
              </DropdownMenu.Group>
              <DropdownMenu.Separator className="my-1 h-px bg-border" />
              {member && (
                <AvailabilityItems
                  member={member}
                  timezone={timezone}
                  busy={busy}
                  onChange={onAvailability}
                  onChooseOffline={() => setOfflineOpen(true)}
                />
              )}
              <DropdownMenu.Item
                disabled={busy}
                onClick={onSignOut}
                className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-accent data-[disabled]:opacity-50"
              >
                <LogOut size={15} />
                Sign out
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        <OfflineDialog
          open={offlineOpen}
          scheduled={!!member?.work_hours}
          busy={busy}
          onClose={() => setOfflineOpen(false)}
          onChange={onAvailability}
        />
      </div>
    </header>
  );
}
