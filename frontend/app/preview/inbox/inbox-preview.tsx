"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Bell,
  ChartNoAxesColumn,
  CheckCheck,
  ChevronDown,
  CircleHelp,
  ContactRound,
  Inbox,
  LayoutGrid,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  Search,
  Send,
  Settings,
  StickyNote,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { WhatsAppIcon } from "@/components/ui/whatsapp-icon";
import { conversations } from "./fixtures";
import styles from "./preview.module.css";

type Conversation = (typeof conversations)[number];
type Filter = "All" | "Unread" | "Assigned to me";
const filters: Filter[] = ["All", "Unread", "Assigned to me"];
const destinations = [
  ["Overview", LayoutGrid],
  ["Contacts", ContactRound],
  ["Reports", ChartNoAxesColumn],
  ["Team", Users],
  ["Settings", Settings],
] as const;

function Avatar({ conversation }: { conversation: Conversation }) {
  return (
    <span className={styles.avatar} data-color={conversation.color}>
      {conversation.initials}
    </span>
  );
}

function Navigation({
  collapsed = false,
  onCollapse,
}: {
  collapsed?: boolean;
  onCollapse?: () => void;
}) {
  return (
    <>
      <div className={styles.workspace}>
        <Dialog>
          <DialogTrigger asChild>
            <button className={styles.identity} aria-label="Switch workspace">
              <span className={styles.logo}>
                <ArrowUpRight size={18} />
              </span>
              {!collapsed && (
                <span>
                  <strong>Northstar Goods</strong>
                  <small>Relay workspace</small>
                </span>
              )}
            </button>
          </DialogTrigger>
          <DialogContent className={styles.dialog}>
            <DialogTitle>Switch workspace</DialogTitle>
            <DialogDescription>
              Northstar Goods is the workspace available in this preview.
            </DialogDescription>
          </DialogContent>
        </Dialog>
        {onCollapse && (
          <Button
            variant="ghost"
            size="icon"
            className={styles.collapse}
            onClick={onCollapse}
            aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
            aria-expanded={!collapsed}
          >
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          </Button>
        )}
      </div>
      <nav className={styles.nav} aria-label="Workspace">
        {!collapsed && <p>Workspace</p>}
        <span
          className={styles.navCurrent}
          aria-current="page"
          aria-label="Team Inbox"
        >
          <Inbox size={18} />
          {!collapsed && "Team Inbox"}
        </span>
        {destinations.map(([label, Icon]) => (
          <button
            key={label}
            disabled
            title={label + " is unavailable in the preview"}
            aria-label={label + " (unavailable in preview)"}
          >
            <Icon size={18} />
            {!collapsed && label}
          </button>
        ))}
      </nav>
      <div className={styles.account}>
        <Dialog>
          <DialogTrigger asChild>
            <button className={styles.identity} aria-label="Sam Reed account">
              <span className={styles.avatar} data-color="green">
                SR
              </span>
              {!collapsed && (
                <span>
                  <strong>Sam Reed</strong>
                  <small>Available</small>
                </span>
              )}
              {!collapsed && (
                <ChevronDown className={styles.accountChevron} size={14} />
              )}
            </button>
          </DialogTrigger>
          <DialogContent className={styles.dialog}>
            <DialogTitle>Sam Reed</DialogTitle>
            <DialogDescription>
              Support agent at Northstar Goods. Status: Available.
            </DialogDescription>
          </DialogContent>
        </Dialog>
      </div>
    </>
  );
}

function CustomerDetails({ conversation }: { conversation: Conversation }) {
  return (
    <>
      <div className={styles.profile}>
        <Avatar conversation={conversation} />
        <strong>{conversation.name}</strong>
        <span>
          <WhatsAppIcon size={14} /> WhatsApp customer
        </span>
      </div>
      <dl className={styles.details}>
        <div>
          <dt>Conversation</dt>
          <dd>{conversation.subject}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>
            <span className={styles.dot} /> Open
          </dd>
        </div>
        <div>
          <dt>Assigned to</dt>
          <dd>{conversation.assigned ? "Sam Reed" : "Unassigned"}</dd>
        </div>
        <div>
          <dt>Channel</dt>
          <dd>WhatsApp</dd>
        </div>
      </dl>
    </>
  );
}

export function InboxPreview() {
  const [queue, setQueue] = useState(conversations);
  const [selectedId, setSelectedId] = useState(conversations[0].id);
  const [threadVisible, setThreadVisible] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("All");
  const [mode, setMode] = useState<"agent" | "note">("agent");
  const [drafts, setDrafts] = useState({ agent: "", note: "" });
  const draft = drafts[mode];
  const setDraft = (text: string) =>
    setDrafts((current) => ({ ...current, [mode]: text }));
  const [announcement, setAnnouncement] = useState("");
  const messagesRef = useRef<HTMLDivElement>(null);
  const threadHeading = useRef<HTMLHeadingElement>(null);
  const selectedRow = useRef<HTMLButtonElement>(null);

  const selected =
    queue.find((conversation) => conversation.id === selectedId) ?? queue[0];
  const visible = queue.filter(
    (conversation) =>
      (filter !== "Unread" || conversation.unread) &&
      (filter !== "Assigned to me" || conversation.assigned) &&
      [
        conversation.name,
        conversation.subject,
        ...conversation.messages
          .filter((message) => message.author !== "note")
          .map((message) => message.text),
      ].some((value) =>
        value.toLowerCase().includes(query.trim().toLowerCase()),
      ),
  );
  const unread = queue.filter((conversation) => conversation.unread).length;

  useEffect(() => {
    const messages = messagesRef.current;
    if (messages) messages.scrollTop = messages.scrollHeight;
  }, [selected, threadVisible]);

  function selectConversation(conversation: Conversation) {
    if (selectedId !== conversation.id) {
      setDrafts({ agent: "", note: "" });
      setMode("agent");
    }
    setSelectedId(conversation.id);
    setThreadVisible(true);
    setQueue((current) =>
      current.map((item) =>
        item.id === conversation.id && item.unread
          ? { ...item, unread: false }
          : item,
      ),
    );
    if (
      window.matchMedia("(max-width: 1023px)").matches ||
      filter === "Unread"
    ) {
      requestAnimationFrame(() => threadHeading.current?.focus());
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message) return;
    setQueue((current) =>
      current.map((item) =>
        item.id === selectedId
          ? {
              ...item,
              messages: [
                ...item.messages,
                { author: mode, text: message, time: "Just now" },
              ],
              time: mode === "agent" ? "Just now" : item.time,
            }
          : item,
      ),
    );
    setDraft("");
    setAnnouncement(
      mode === "agent" ? "Simulated reply sent." : "Private note added.",
    );
  }

  return (
    <main
      className={styles.shell}
      data-collapsed={collapsed}
      data-thread={threadVisible}
    >
      <aside className={styles.sidebar} aria-label="Workspace navigation">
        <Navigation
          collapsed={collapsed}
          onCollapse={() => setCollapsed(!collapsed)}
        />
      </aside>
      <header className={styles.topbar}>
        <div className={styles.topTitle}>
          <Dialog>
            <DialogTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className={styles.mobileMenu}
                aria-label="Open workspace navigation"
              >
                <Menu />
              </Button>
            </DialogTrigger>
            <DialogContent className={styles.drawer}>
              <DialogTitle className="sr-only">
                Workspace navigation
              </DialogTitle>
              <DialogDescription className="sr-only">
                Northstar Goods workspace destinations
              </DialogDescription>
              <Navigation />
            </DialogContent>
          </Dialog>
          <h1>Team Inbox</h1>
          <span className={styles.preview}>Preview</span>
        </div>
        <div className={styles.utility}>
          <span
            className={styles.connection}
            aria-label="WhatsApp connected in the preview"
          >
            <WhatsAppIcon size={15} />
            <span>WhatsApp connected</span>
          </span>
          <Dialog>
            <DialogTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Workspace updates"
              >
                <Bell />
              </Button>
            </DialogTrigger>
            <DialogContent className={styles.dialog}>
              <DialogTitle>Workspace updates</DialogTitle>
              <DialogDescription>
                There are no new updates for Northstar Goods.
              </DialogDescription>
            </DialogContent>
          </Dialog>
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Inbox help">
                <CircleHelp />
              </Button>
            </DialogTrigger>
            <DialogContent className={styles.dialog}>
              <DialogTitle>Inbox help</DialogTitle>
              <DialogDescription>
                Search or filter conversations to find a customer. Use Reply to
                simulate a WhatsApp message, or Private note to leave an
                internal update. Refresh to reset the preview.
              </DialogDescription>
            </DialogContent>
          </Dialog>
        </div>
      </header>

      <section className={styles.queue} aria-labelledby="queue-title">
        <div className={styles.queueControls}>
          <div className={styles.queueTitle}>
            <h2 id="queue-title">Conversations</h2>
            <span>{visible.length}</span>
          </div>
          <label className={styles.search}>
            <Search size={16} />
            <input
              id="preview-search"
              type="search"
              placeholder="Search conversations"
              aria-label="Search conversations"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div
            className={styles.filters}
            role="group"
            aria-label="Conversation filters"
          >
            {filters.map((item) => (
              <button
                key={item}
                aria-pressed={filter === item}
                onClick={() => setFilter(item)}
              >
                {item}
                {item === "Unread" && <span> {unread}</span>}
              </button>
            ))}
          </div>
        </div>
        <div className={styles.rows}>
          {visible.length === 0 && (
            <p className={styles.empty} role="status">
              No conversations found.
            </p>
          )}
          {visible.map((conversation) => {
            const lastMessage = conversation.messages
              .filter((message) => message.author !== "note")
              .at(-1);
            return (
              <button
                key={conversation.id}
                ref={conversation.id === selectedId ? selectedRow : undefined}
                className={styles.row}
                aria-pressed={conversation.id === selectedId}
                onClick={() => selectConversation(conversation)}
              >
                <Avatar conversation={conversation} />
                <span className={styles.snippet}>
                  <strong>{conversation.name}</strong>
                  <span>{lastMessage?.text}</span>
                </span>
                <span className={styles.rowMeta}>
                  {conversation.time}
                  {conversation.unread && (
                    <span className={styles.unread} aria-label="Unread" />
                  )}
                </span>
              </button>
            );
          })}
        </div>
        <footer className={styles.queueFooter}>
          <span className={styles.dot} /> WhatsApp inbox
        </footer>
      </section>

      <section className={styles.thread} aria-labelledby="thread-title">
        <header className={styles.threadHeader}>
          <Button
            variant="ghost"
            size="icon"
            className={styles.back}
            aria-label="Back to conversations"
            onClick={() => {
              setThreadVisible(false);
              requestAnimationFrame(() =>
                (
                  selectedRow.current ??
                  document.getElementById("preview-search")
                )?.focus(),
              );
            }}
          >
            <ArrowLeft />
          </Button>
          <Avatar conversation={selected} />
          <div className={styles.threadName}>
            <h2 id="thread-title" tabIndex={-1} ref={threadHeading}>
              {selected.name}
            </h2>
            <span>
              <WhatsAppIcon size={13} /> WhatsApp{" "}
              <span aria-hidden="true">·</span> {selected.subject}
            </span>
          </div>
          <label className={styles.assignment}>
            <span className="sr-only">Assigned to</span>
            <select
              value={selected.assigned ? "sam" : "unassigned"}
              onChange={(event) => {
                const assigned = event.target.value === "sam";
                setQueue((current) =>
                  current.map((item) =>
                    item.id === selectedId ? { ...item, assigned } : item,
                  ),
                );
              }}
            >
              <option value="sam">Sam Reed</option>
              <option value="unassigned">Unassigned</option>
            </select>
            <ChevronDown size={14} />
          </label>
          <Dialog>
            <DialogTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className={styles.detailsTrigger}
                aria-label="Customer overview"
              >
                <PanelRight />
              </Button>
            </DialogTrigger>
            <DialogContent className={styles.dialog}>
              <DialogTitle>Customer overview</DialogTitle>
              <DialogDescription className="sr-only">
                Customer and conversation details
              </DialogDescription>
              <CustomerDetails conversation={selected} />
            </DialogContent>
          </Dialog>
        </header>

        <div
          className={styles.messages}
          ref={messagesRef}
          aria-label="Messages"
          tabIndex={0}
        >
          <div className={styles.timeline}>
            <div className={styles.date}>
              {selected.messages[0].time === "Yesterday"
                ? "Yesterday"
                : "Today"}
            </div>
            {selected.messages.map((message, index) => (
              <div
                className={styles.message}
                data-author={message.author}
                key={index}
              >
                <span className={styles.messageAuthor}>
                  {message.author === "note" ? (
                    <>
                      <StickyNote size={13} /> Private note
                    </>
                  ) : message.author === "agent" ? (
                    "Sam Reed"
                  ) : (
                    selected.name
                  )}
                </span>
                <p>{message.text}</p>
                <span className={styles.timestamp}>
                  {message.time}
                  {message.author === "agent" && (
                    <CheckCheck size={15} aria-label="Simulated delivery" />
                  )}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className={styles.composerArea}>
          <form className={styles.composer} onSubmit={submit}>
            <div
              className={styles.modes}
              role="group"
              aria-label="Compose mode"
            >
              <button
                type="button"
                aria-pressed={mode === "agent"}
                onClick={() => setMode("agent")}
              >
                <WhatsAppIcon size={15} /> Reply
              </button>
              <button
                type="button"
                aria-pressed={mode === "note"}
                onClick={() => setMode("note")}
              >
                <StickyNote size={15} /> Private note
              </button>
            </div>
            <textarea
              aria-label={
                mode === "agent" ? "Write a reply" : "Write a private note"
              }
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={
                mode === "agent" ? "Write a reply…" : "Write a private note…"
              }
              rows={2}
            />
            <div className={styles.composeFooter}>
              <span>
                {mode === "agent"
                  ? "Simulated WhatsApp reply"
                  : "Visible only to your team"}
              </span>
              <Button
                type="submit"
                className={styles.send}
                disabled={!draft.trim()}
              >
                {mode === "agent" ? "Send reply" : "Add note"}{" "}
                {mode === "agent" ? <Send /> : <StickyNote />}
              </Button>
            </div>
          </form>
          <span className="sr-only" role="status">
            {announcement}
          </span>
        </div>
      </section>

      <aside className={styles.customer} aria-label="Customer overview">
        <h2>Customer overview</h2>
        <CustomerDetails conversation={selected} />
      </aside>
    </main>
  );
}
