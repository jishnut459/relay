"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ChevronDown,
  Headset,
  MoreVertical,
  PanelRight,
  Timer,
  UsersRound,
} from "lucide-react";
import { DropdownMenu, Popover } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Select, SelectItem } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { replyWindow } from "@/lib/reply-window";
import { InboxDialogContent } from "@/components/inbox-dialog";
import { activityText, type AuditEvent } from "@/lib/activity";
import type { Conversation, Member, User, Team } from "@/lib/api";

type Update = (data: {
  status?: string;
  assigned_to?: string;
  team_id?: string;
  auto?: boolean;
  takeover?: boolean;
  tags?: string[];
}) => Promise<void>;
export function ActiveChatHeader({
  conversation,
  teams,
  user,
  members,
  busy,
  onUpdate,
  onBack,
  onLoadHistory,
  history,
  contactDetails,
  detailsVisible,
  onToggleDetails,
}: {
  conversation?: Conversation;
  teams: Team[];
  user: User;
  members: Member[];
  busy: boolean;
  onUpdate: Update;
  onBack: () => void;
  onLoadHistory: () => Promise<void>;
  history: AuditEvent[];
  contactDetails: ReactNode;
  detailsVisible: boolean;
  onToggleDetails: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [contactOpen, setContactOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const media = globalThis.matchMedia("(min-width: 1280px)");
    const sync = () => setWide(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(interval);
  }, []);
  const window = replyWindow(conversation?.last_inbound, now);
  const showContact = () => setContactOpen(true);
  const showHistory = () => {
    setHistoryOpen(true);
    void onLoadHistory();
  };
  const toggleDetails = () => {
    if (globalThis.matchMedia("(min-width: 1280px)").matches) onToggleDetails();
    else setContactOpen((open) => !open);
  };
  return (
    <>
      <header className="thread-header">
        <div className="thread-heading-left">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="thread-back"
            aria-label="Back to conversations"
            onClick={onBack}
          >
            <ArrowLeft size={16} />
          </Button>
          <span className="thread-support-icon">
            <Headset size={18} />
          </span>
          <div className="thread-identity">
            <h2>{conversation?.name || "Conversation"}</h2>
            <p>{conversation?.human ? "Human support" : "Bot available"}</p>
          </div>
          <DropdownMenu.Root>
            <Tooltip content="Customer actions">
              <DropdownMenu.Trigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="thread-square-action"
                  aria-label="Customer actions"
                >
                  <ChevronDown size={15} />
                </Button>
              </DropdownMenu.Trigger>
            </Tooltip>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="start"
                sideOffset={8}
                className="thread-dropdown"
              >
                <DropdownMenu.Item
                  className="thread-menu-item"
                  onSelect={showContact}
                >
                  Contact details
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  className="thread-menu-item"
                  onSelect={showHistory}
                >
                  Conversation history
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
          <Popover.Root>
            <Tooltip content="Manage assignment">
              <Popover.Trigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="thread-square-action"
                  aria-label="Manage assignment"
                >
                  <UsersRound size={16} />
                </Button>
              </Popover.Trigger>
            </Tooltip>
            <Popover.Portal>
              <Popover.Content
                align="start"
                sideOffset={8}
                className="thread-dropdown w-72 max-w-[calc(100vw-2rem)] space-y-3"
                aria-label="Assignment controls"
              >
                <label className="block space-y-2 text-xs">
                  Assigned team
                  <Select
                    aria-label="Assign team"
                    value={
                      conversation?.team_id ||
                      teams.find((t) => t.is_default)?.id ||
                      ""
                    }
                    disabled={busy}
                    onValueChange={(team_id) => onUpdate({ team_id })}
                  >
                    {teams.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </Select>
                </label>
                <p className="text-xs font-semibold">Assigned teammate</p>
                <Select
                  aria-label="Assign agent"
                  value={conversation?.assigned_to || ""}
                  disabled={busy}
                  onValueChange={(value) => onUpdate({ assigned_to: value })}
                  className="w-full text-xs"
                >
                  <SelectItem value="">Unassigned</SelectItem>
                  {members
                    .filter(
                      (member) =>
                        member.role !== "agent" ||
                        teams.some(
                          (t) =>
                            member.team_ids?.includes(t.id) &&
                            (t.is_default || t.id === conversation?.team_id),
                        ),
                    )
                    .map((member) => (
                      <SelectItem key={member.id} value={member.id}>
                        {member.id === user.id ? "You" : member.email}
                        {member.available ? "" : " (away)"}
                      </SelectItem>
                    ))}
                </Select>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => onUpdate({ auto: true })}
                  >
                    Auto assign
                  </Button>
                  {!conversation?.human && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        onUpdate({ takeover: true, assigned_to: user.id })
                      }
                    >
                      Take over
                    </Button>
                  )}
                </div>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </div>
        <div className="thread-heading-right">
          <Tooltip content={window.description}>
            <span
              className="thread-reply-window"
              tabIndex={0}
              aria-label={`Reply window: ${window.label}`}
            >
              <Timer size={14} />
              <span>{window.label}</span>
            </span>
          </Tooltip>
          <Select
            aria-label="Conversation status"
            value={conversation?.status || "open"}
            disabled={busy}
            onValueChange={(status) => onUpdate({ status })}
            className="thread-status-select"
          >
            <SelectItem value="open">Open</SelectItem>
            <SelectItem value="closed">Closed</SelectItem>
          </Select>
          <DropdownMenu.Root>
            <Tooltip content="More conversation actions">
              <DropdownMenu.Trigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="More conversation actions"
                >
                  <MoreVertical size={17} />
                </Button>
              </DropdownMenu.Trigger>
            </Tooltip>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={8}
                className="thread-dropdown"
              >
                <DropdownMenu.Item
                  className="thread-menu-item"
                  onSelect={showHistory}
                >
                  Conversation history
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  className="thread-menu-item"
                  onSelect={showContact}
                >
                  Contact details and tags
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
          <Tooltip
            content={
              wide && detailsVisible
                ? "Hide contact details"
                : "Show contact details"
            }
          >
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Contact details"
              aria-expanded={wide ? detailsVisible : contactOpen}
              onClick={toggleDetails}
            >
              <PanelRight size={16} />
            </Button>
          </Tooltip>
        </div>
      </header>
      <Dialog open={contactOpen} onOpenChange={setContactOpen}>
        <InboxDialogContent>
          <DialogHeader>
            <DialogTitle>Contact details</DialogTitle>
            <DialogDescription>
              Customer and conversation overview.
            </DialogDescription>
          </DialogHeader>
          <div className="inbox-dialog-body">{contactDetails}</div>
        </InboxDialogContent>
      </Dialog>
      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <InboxDialogContent>
          <DialogHeader>
            <DialogTitle>Conversation history</DialogTitle>
            <DialogDescription>
              Assignment, status and message activity.
            </DialogDescription>
          </DialogHeader>
          <div className="inbox-dialog-body space-y-3">
            {history.map((event) => (
              <div key={event.id} className="text-xs border-b pb-3">
                <p className="break-all">
                  {activityText(event, members) || event.action}
                </p>
                <time className="text-muted-foreground mt-1 block">
                  {new Date(event.created_at).toLocaleString()}
                </time>
              </div>
            ))}
          </div>
        </InboxDialogContent>
      </Dialog>
    </>
  );
}
