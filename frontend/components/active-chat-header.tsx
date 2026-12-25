"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Clock,
  ContactRound,
  History,
  MoreVertical,
  PanelRight,
  RotateCcw,
  UserRound,
} from "lucide-react";
import { DropdownMenu, Popover } from "@/components/ui/overlays";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AssignmentControls } from "@/components/assignment-controls";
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
/** What is open over the chat. "more" and "assign" exist on phones alone. */
type Sheet = "" | "more" | "assign" | "contact" | "history";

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
  historyLoading,
  actionError,
  onClearError,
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
  historyLoading: boolean;
  /** Why the last change to this chat failed. The page's own alert is behind the sheet. */
  actionError: string;
  onClearError: () => void;
  contactDetails: ReactNode;
  detailsVisible: boolean;
  onToggleDetails: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  // One value, so that one sheet can replace another but never cover it.
  const [sheet, setSheet] = useState<Sheet>("");
  const screen = useScreen();
  const phone = screen === "phone";
  const wide = screen === "desktop";
  // On desktop the details have a column. The dialog is centred there.
  const [contactCentered, setContactCentered] = useState(false);
  const [lastScreen, setLastScreen] = useState(screen);
  if (screen !== lastScreen) {
    setLastScreen(screen);
    // The column takes over from an open panel, so there is only one copy.
    if (wide && detailsVisible && sheet === "contact") setSheet("");
    else setContactCentered(wide);
    // Other screens have a menu and a popover instead.
    if (sheet === "more" || sheet === "assign") setSheet("");
  }
  const detailsButton = useRef<HTMLButtonElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const nameButton = useRef<HTMLButtonElement>(null);
  const opener = useRef(moreButton);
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
  const contactSide = phone ? "full" : contactCentered ? "center" : "right";
  const showContact = (from: typeof moreButton) => {
    opener.current = from;
    onClearError();
    setContactCentered(wide);
    setSheet("contact");
  };
  const showHistory = () => {
    opener.current = moreButton;
    setSheet("history");
    void onLoadHistory();
  };
  const toggleDetails = () => {
    if (wide) onToggleDetails();
    else showContact(detailsButton);
  };
  const sheetProps = (name: Sheet) => ({
    open: sheet === name,
    // The sheet that takes over from this one must stay open.
    onOpenChange: (open: boolean) => {
      if (!open) setSheet((current) => (current === name ? "" : current));
    },
  });
  const returnFocus = () => {
    // The next sheet takes the focus itself.
    if (sheet) return false;
    // A resize can hide the button that opened this.
    const from = opener.current.current;
    return from?.getClientRects().length ? from : moreButton.current;
  };
  // On desktop the page's alert stays in view.
  const sheetError = !wide && actionError && (
    <p role="alert" className="text-sm text-red-700">
      {actionError}
    </p>
  );
  const assignment = (
    <AssignmentControls
      conversation={conversation}
      teams={teams}
      members={members}
      user={user}
      busy={busy}
      onUpdate={onUpdate}
    />
  );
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
            <ArrowLeft className="size-5" />
          </Button>
          <div className="thread-customer">
            <span className="customer-avatar size-9!">
              {(conversation?.name || "?").slice(0, 2).toUpperCase()}
            </span>
            <div className="thread-identity">
              <h2>{conversation?.name || "Conversation"}</h2>
              {conversation && (
                <p>
                  {!phone
                    ? `+${conversation.phone}`
                    : window.open
                      ? `${timeLeft} left to reply`
                      : "Reply window closed"}
                </p>
              )}
            </div>
            {phone && (
              // Beside the heading, not around it, so the name stays a heading.
              <button
                ref={nameButton}
                type="button"
                className="absolute inset-0 rounded-md"
                aria-label="Contact details"
                aria-haspopup="dialog"
                onClick={() => showContact(nameButton)}
              />
            )}
          </div>
        </div>
        <div className="thread-heading-right">
          {!phone && (
            <>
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
                    {assignment}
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
            </>
          )}
          <Tooltip
            content={closed ? "Reopen" : "Resolve"}
            disabled={!resolveIconOnly}
          >
            <Button
              ref={resolveButton}
              type="button"
              size="sm"
              variant={closed || phone ? "outline" : "default"}
              className={
                closed || phone
                  ? "thread-resolve"
                  : "thread-resolve bg-foreground text-white hover:bg-foreground/85"
              }
              aria-label={closed ? "Reopen" : "Resolve"}
              disabled={busy || !conversation}
              onClick={() => onUpdate({ status: closed ? "open" : "closed" })}
            >
              {!phone &&
                (closed ? <RotateCcw size={14} /> : <Check size={14} />)}
              <span ref={resolveLabel} className="thread-wide">
                {closed ? "Reopen" : "Resolve"}
              </span>
            </Button>
          </Tooltip>
          {phone ? (
            <Button
              ref={moreButton}
              type="button"
              variant="ghost"
              size="icon-sm"
              className="thread-square-action"
              aria-label="More conversation actions"
              aria-haspopup="dialog"
              onClick={() => {
                opener.current = moreButton;
                setSheet("more");
              }}
            >
              <MoreVertical className="size-5" />
            </Button>
          ) : (
            <>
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
                  aria-expanded={wide ? detailsVisible : sheet === "contact"}
                  onClick={toggleDetails}
                >
                  <PanelRight size={16} />
                </Button>
              </Tooltip>
            </>
          )}
        </div>
      </header>
      <Dialog {...sheetProps("more")}>
        <InboxDialogContent
          side="bottom"
          className="more-sheet"
          finalFocus={returnFocus}
        >
          <DialogHeader>
            <DialogTitle>Chat actions</DialogTitle>
          </DialogHeader>
          <div className="inbox-dialog-body">
            <button
              type="button"
              onClick={() => {
                onClearError();
                setSheet("assign");
              }}
            >
              <UserRound aria-hidden="true" />
              Assigned to{" "}
              <span className="more-sheet-value">
                {assigneeName || "Unassigned"}
              </span>
            </button>
            <button type="button" onClick={() => showContact(moreButton)}>
              <ContactRound aria-hidden="true" />
              Contact details
            </button>
            <button type="button" onClick={showHistory}>
              <History aria-hidden="true" />
              Conversation history
            </button>
          </div>
        </InboxDialogContent>
      </Dialog>
      <Dialog {...sheetProps("assign")}>
        <InboxDialogContent
          side="bottom"
          className="assign-sheet"
          finalFocus={returnFocus}
        >
          <DialogHeader>
            <DialogTitle>Assign chat</DialogTitle>
          </DialogHeader>
          {sheetError}
          <div className="inbox-dialog-body space-y-3">{assignment}</div>
        </InboxDialogContent>
      </Dialog>
      <Dialog {...sheetProps("contact")}>
        <InboxDialogContent side={contactSide} finalFocus={returnFocus}>
          <DialogHeader>
            <DialogTitle>Contact details</DialogTitle>
            <DialogDescription
              className={contactSide === "center" ? undefined : "sr-only"}
            >
              Customer and conversation overview.
            </DialogDescription>
          </DialogHeader>
          {sheetError}
          <div className="inbox-dialog-body">{contactDetails}</div>
        </InboxDialogContent>
      </Dialog>
      <Dialog {...sheetProps("history")}>
        <InboxDialogContent
          side={phone ? "full" : "center"}
          finalFocus={returnFocus}
        >
          <DialogHeader>
            <DialogTitle>Conversation history</DialogTitle>
            <DialogDescription>
              Assignment, status and message activity.
            </DialogDescription>
          </DialogHeader>
          {sheetError && (
            <div className="space-y-2">
              {sheetError}
              <Button
                type="button"
                variant="outline"
                onClick={() => void onLoadHistory()}
              >
                Retry
              </Button>
            </div>
          )}
          <div className="inbox-dialog-body space-y-3">
            {!wide && historyLoading && !history.length && (
              <p role="status" className="text-sm text-muted-foreground">
                Loading history…
              </p>
            )}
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
