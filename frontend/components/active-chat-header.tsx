"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Clock,
  MoreVertical,
  PanelRight,
  RotateCcw,
} from "lucide-react";
import { DropdownMenu, Popover } from "@/components/ui/overlays";
import { Button } from "@/components/ui/button";
import { Select, SelectItem } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useScreen } from "@/components/use-screen";
import { replyWindow } from "@/lib/reply-window";
import { InboxDialogContent } from "@/components/inbox-dialog";
import { activityText, type AuditEvent } from "@/lib/activity";
import type { Conversation, Member, User, Team } from "@/lib/api";

type Update = (data: {
  status?: string;
  assigned_to?: string;
  team_id?: string;
  auto?: boolean;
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
  const screen = useScreen();
  const wide = screen === "desktop";
  // On desktop the details have a column. The dialog is centred there.
  const [contactCentered, setContactCentered] = useState(false);
  const [lastScreen, setLastScreen] = useState(screen);
  if (screen !== lastScreen) {
    setLastScreen(screen);
    // The column takes over from an open panel, so there is only one copy.
    if (wide && detailsVisible) setContactOpen(false);
    else setContactCentered(wide);
  }
  const detailsButton = useRef<HTMLButtonElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const contactOpener = useRef(moreButton);
  const resolveButton = useRef<HTMLButtonElement>(null);
  const resolveLabel = useRef<HTMLSpanElement>(null);
  const [resolveIconOnly, setResolveIconOnly] = useState(false);
  useEffect(() => {
    // The stylesheet decides where the label fits, and the button's size follows.
    const observer = new ResizeObserver(() =>
      setResolveIconOnly(!resolveLabel.current?.getClientRects().length),
    );
    observer.observe(resolveButton.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(interval);
  }, []);
  const window = replyWindow(conversation?.last_inbound, now);
  const assignee = members.find((m) => m.id === conversation?.assigned_to);
  const assigneeName = !conversation?.assigned_to
    ? ""
    : conversation.assigned_to === user.id
      ? "You"
      : assignee?.name || assignee?.email || "a teammate";
  const [hours, minutes] = window.open
    ? window.label.split(":").map(Number)
    : [0, 0];
  const timeLeft = hours ? `${hours}h` : `${minutes}m`;
  const closed = conversation?.status === "closed";
  const contactSide =
    screen === "phone" ? "full" : contactCentered ? "center" : "right";
  const showContact = (opener: typeof moreButton) => {
    contactOpener.current = opener;
    setContactCentered(wide);
    setContactOpen(true);
  };
  const showHistory = () => {
    setHistoryOpen(true);
    void onLoadHistory();
  };
  const toggleDetails = () => {
    if (wide) onToggleDetails();
    else showContact(detailsButton);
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
          <span className="customer-avatar size-9!">
            {(conversation?.name || "?").slice(0, 2).toUpperCase()}
          </span>
          <div className="thread-identity">
            <h2>{conversation?.name || "Conversation"}</h2>
            {conversation && <p>+{conversation.phone}</p>}
          </div>
        </div>
        <div className="thread-heading-right">
          <Popover.Root>
            <Popover.Trigger
              render={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="thread-square-action thread-assignee"
                  aria-label="Manage assignment"
                >
                  {assigneeName ? (
                    <>
                      <span className="thread-wide text-muted-foreground">
                        Assigned to
                      </span>
                      <b className="max-w-32 truncate font-semibold">
                        {assigneeName}
                      </b>
                    </>
                  ) : (
                    <b className="font-semibold">Unassigned</b>
                  )}
                  <ChevronDown size={14} />
                </Button>
              }
            />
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
                </div>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
          <Tooltip content={window.description}>
            <span
              className="thread-reply-window"
              tabIndex={0}
              aria-label={`Reply window: ${window.label}`}
            >
              <Clock size={14} />
              {window.open ? (
                <span>
                  {timeLeft}
                  <span className="thread-wide"> left to reply</span>
                </span>
              ) : (
                <span>
                  <span className="thread-wide">Reply window </span>closed
                </span>
              )}
            </span>
          </Tooltip>
          <Tooltip
            content={closed ? "Reopen" : "Resolve"}
            disabled={!resolveIconOnly}
          >
            <Button
              ref={resolveButton}
              type="button"
              size="sm"
              variant={closed ? "outline" : "default"}
              className={
                closed
                  ? "thread-resolve"
                  : "thread-resolve bg-foreground text-white hover:bg-foreground/85"
              }
              aria-label={closed ? "Reopen" : "Resolve"}
              disabled={busy || !conversation}
              onClick={() => onUpdate({ status: closed ? "open" : "closed" })}
            >
              {closed ? <RotateCcw size={14} /> : <Check size={14} />}
              <span ref={resolveLabel} className="thread-wide">
                {closed ? "Reopen" : "Resolve"}
              </span>
            </Button>
          </Tooltip>
          <DropdownMenu.Root>
            <Tooltip content="More conversation actions">
              <DropdownMenu.Trigger
                render={
                  <Button
                    ref={moreButton}
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="More conversation actions"
                  >
                    <MoreVertical size={17} />
                  </Button>
                }
              />
            </Tooltip>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={8}
                className="thread-dropdown"
              >
                <DropdownMenu.Item
                  className="thread-menu-item"
                  onClick={showHistory}
                >
                  Conversation history
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  className="thread-menu-item"
                  onClick={() => showContact(moreButton)}
                >
                  Contact details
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
              ref={detailsButton}
              type="button"
              variant="ghost"
              size="icon-sm"
              className="thread-details"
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
        <InboxDialogContent
          side={contactSide}
          finalFocus={() => {
            // A resize can hide the button that opened the details.
            const opener = contactOpener.current.current;
            return opener?.getClientRects().length
              ? opener
              : moreButton.current;
          }}
        >
          <DialogHeader>
            <DialogTitle>Contact details</DialogTitle>
            <DialogDescription
              className={contactSide === "center" ? undefined : "sr-only"}
            >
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
