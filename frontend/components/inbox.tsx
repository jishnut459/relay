"use client";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  CheckCheck,
  Inbox as InboxIcon,
  Paperclip,
  Send,
  StickyNote,
  UserRound,
  Search,
  ContactRound,
  CircleCheck,
  Zap,
  Smile,
  LayoutTemplate,
  ArrowDown,
} from "lucide-react";
import { Select, SelectItem } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip } from "@/components/ui/tooltip";
import { WhatsAppIcon } from "@/components/ui/whatsapp-icon";
import { ActiveChatHeader } from "@/components/active-chat-header";
import { useAgentChatActivity } from "@/components/use-agent-chat-activity";
import { QuickReplyInput } from "@/components/quick-reply-input";
import { InboxDialogContent } from "@/components/inbox-dialog";
import { useInboxScroll } from "@/components/use-inbox-scroll";
import { replyWindow } from "@/lib/reply-window";
import { Popover } from "radix-ui";
import { activityText, type AuditEvent } from "@/lib/activity";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  api,
  type User,
  type Member,
  type Conversation,
  type Message,
  type Template,
  type Team,
} from "@/lib/api";
type Run = (f: () => Promise<void>) => Promise<void>;
export function Inbox({
  base,
  user,
  members,
  revision,
  connected,
  canManageReplies,
  run,
  busy,
  toolbarAction,
  initialConversation = "",
  firstConversationBanner,
}: {
  base: string;
  user: User;
  members: Member[];
  revision: number;
  connected: boolean;
  canManageReplies: boolean;
  run: Run;
  busy: boolean;
  toolbarAction?: ReactNode;
  initialConversation?: string;
  firstConversationBanner?: ReactNode;
}) {
  const [conversations, setConversations] = useState<Conversation[]>([]),
    [selected, setSelected] = useState(initialConversation),
    [messages, setMessages] = useState<Message[]>([]),
    [filter, setFilter] = useState("open"),
    [assigned, setAssigned] = useState(""),
    [search, setSearch] = useState(""),
    [searchExpanded, setSearchExpanded] = useState(false),
    [unreadOnly, setUnreadOnly] = useState(false),
    [loading, setLoading] = useState(true),
    [loadingMessages, setLoadingMessages] = useState(false),
    [body, setBody] = useState(""),
    [note, setNote] = useState(false),
    [showTemplates, setShowTemplates] = useState(false),
    [quickRepliesOpen, setQuickRepliesOpen] = useState(false),
    [detailsVisible, setDetailsVisible] = useState(true),
    [emojiOpen, setEmojiOpen] = useState(false),
    [media, setMedia] = useState(""),
    [hasMore, setHasMore] = useState(false),
    [hasMoreConversations, setHasMoreConversations] = useState(false),
    [loadError, setLoadError] = useState(""),
    [audit, setAudit] = useState<AuditEvent[]>([]),
    [activity, setActivity] = useState<AuditEvent[]>([]),
    [tag, setTag] = useState("");
  const [templates, setTemplates] = useState<Template[]>([]),
    [template, setTemplate] = useState<Template | null>(null),
    [templateValues, setTemplateValues] = useState<string[]>([]);
  const searchInput = useRef<HTMLInputElement>(null);
  const replyInput = useRef<HTMLTextAreaElement>(null);
  const modeDrafts = useRef<
    Record<
      string,
      {
        body: string;
        media: string;
        template: Template | null;
        values: string[];
        showTemplates: boolean;
      }
    >
  >({});
  const [teams, setTeams] = useState<Team[]>([]);
  useEffect(() => {
    let current = true;
    api<Team[]>(`${base}/teams`)
      .then((value) => {
        if (current) setTeams(value);
      })
      .catch((e) => {
        if (current) setLoadError(e.message);
      });
    return () => {
      current = false;
    };
  }, [base, revision]);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (searchExpanded) searchInput.current?.focus();
  }, [searchExpanded]);
  const templatePreview = template
    ? template.body.replace(
        /\{\{([1-9][0-9]?)\}\}/g,
        (token, index) => templateValues[Number(index) - 1] || token,
      ) + (template.footer ? `\n\n${template.footer}` : "")
    : "";
  useEffect(() => {
    let current = true;
    if (connected)
      api<Template[]>(`${base}/templates`)
        .then((value) => {
          if (current) setTemplates(value);
        })
        .catch((e) => {
          if (current) setLoadError(e.message);
        });
    else setTemplates([]);
    return () => {
      current = false;
    };
  }, [base, connected]);
  const [activeSnapshot, setActiveSnapshot] = useState<Conversation | null>(
    null,
  );
  const listRequest = useRef(0),
    messageRequest = useRef(0),
    detailRequest = useRef(0),
    mounted = useRef(true);
  const scope = useRef({ base, selected, filter, assigned });
  const invalidateList = useCallback(() => {
    listRequest.current++;
  }, []);
  const invalidateSelection = useCallback(() => {
    messageRequest.current++;
    detailRequest.current++;
  }, []);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      invalidateList();
      invalidateSelection();
    };
  }, [invalidateList, invalidateSelection]);
  useLayoutEffect(() => {
    scope.current = { base, selected, filter, assigned };
  }, [base, selected, filter, assigned]);
  const currentSelection = useCallback(
    (workspace: string, id: string) =>
      mounted.current &&
      scope.current.base === workspace &&
      scope.current.selected === id,
    [],
  );
  const currentList = useCallback(
    (workspace: string, status: string, assignment: string) =>
      mounted.current &&
      scope.current.base === workspace &&
      scope.current.filter === status &&
      scope.current.assigned === assignment,
    [],
  );
  useLayoutEffect(() => {
    invalidateList();
    setConversations([]);
    setHasMoreConversations(false);
    setLoading(true);
    return invalidateList;
  }, [base, filter, assigned, invalidateList]);
  useLayoutEffect(() => {
    invalidateSelection();
    setMessages([]);
    setHasMore(false);
    setBody("");
    modeDrafts.current = {};
    setMedia("");
    setTemplate(null);
    setTemplateValues([]);
    setTag("");
    setNote(false);
    setShowTemplates(false);
    setQuickRepliesOpen(false);
    setEmojiOpen(false);
    setAudit([]);
    setActivity([]);
    setLoadError("");
    setActiveSnapshot((c) => (c?.id === selected ? c : null));
    setLoadingMessages(!!selected);
    return invalidateSelection;
  }, [base, selected, invalidateSelection]);
  const active =
      (activeSnapshot?.id === selected ? activeSnapshot : undefined) ||
      conversations.find((c) => c.id === selected),
    path = `${base}/conversations/${selected}`;
  const activityThread = useAgentChatActivity(active ? path : undefined);
  const latestMessage = messages[0]?.id;
  const latestActivity = activity[0]?.id;
  const timeline = useInboxScroll(
    `${base}:${selected}`,
    `${latestMessage}:${latestActivity}:${messages.length}:${activity.length}`,
  );
  const windowOpen = replyWindow(active?.last_inbound, now).open;
  useEffect(() => {
    if (selected && latestMessage)
      api(path, "PATCH", { read: true }).catch((e) => {
        if (currentSelection(base, selected)) setLoadError(e.message);
      });
  }, [selected, latestMessage, path, base, currentSelection]);
  const load = useCallback(async () => {
    if (!currentList(base, filter, assigned)) return;
    const request = ++listRequest.current;
    try {
      setLoadError("");
      const cs = await api<Conversation[]>(
        `${base}/conversations?status=${filter}&assigned=${assigned}&limit=50`,
      );
      if (
        request !== listRequest.current ||
        !currentList(base, filter, assigned)
      )
        return;
      setConversations(cs);
      setHasMoreConversations(cs.length === 50);
    } catch (e) {
      if (
        request === listRequest.current &&
        currentList(base, filter, assigned)
      )
        setLoadError((e as Error).message);
    } finally {
      if (
        request === listRequest.current &&
        currentList(base, filter, assigned)
      )
        setLoading(false);
    }
  }, [base, filter, assigned, currentList]);
  const loadSelected = useCallback(async () => {
    if (!selected || !currentSelection(base, selected)) return;
    const request = ++detailRequest.current;
    try {
      const conversation = await api<Conversation>(
        `${base}/conversations/${selected}`,
      );
      if (request === detailRequest.current && currentSelection(base, selected))
        setActiveSnapshot(conversation);
    } catch (e) {
      if (
        request === detailRequest.current &&
        currentSelection(base, selected)
      ) {
        if (
          [403, 404].includes((e as Error & { status?: number }).status || 0)
        ) {
          setSelected("");
          setActiveSnapshot(null);
          setMessages([]);
        } else setLoadError((e as Error).message);
      }
    }
  }, [base, selected, currentSelection]);
  const loadMessages = useCallback(async () => {
    if (!selected || !currentSelection(base, selected)) return;
    const request = ++messageRequest.current;
    try {
      const [ms, history] = await Promise.all([
        api<Message[]>(`${base}/conversations/${selected}/messages?limit=50`),
        api<AuditEvent[]>(
          `${base}/conversations/${selected}/audit?activity=true`,
        ),
      ]);
      if (
        request !== messageRequest.current ||
        !currentSelection(base, selected)
      )
        return;
      setMessages((old) =>
        [...new Map([...old, ...ms].map((m) => [m.id, m])).values()].sort(
          (a, b) => b.position - a.position,
        ),
      );
      setHasMore(ms.length === 50);
      setActivity(history);
    } catch (e) {
      if (
        request === messageRequest.current &&
        currentSelection(base, selected)
      )
        setLoadError((e as Error).message);
    } finally {
      if (
        request === messageRequest.current &&
        currentSelection(base, selected)
      )
        setLoadingMessages(false);
    }
  }, [selected, base, currentSelection]);
  useEffect(() => {
    load();
  }, [load, revision]);
  useEffect(() => {
    loadMessages();
    loadSelected();
  }, [loadMessages, loadSelected, revision]);
  const update = (data: {
    status?: string;
    assigned_to?: string;
    team_id?: string;
    tags?: string[];
    auto?: boolean;
  }) =>
    run(async () => {
      listRequest.current++;
      detailRequest.current++;
      await api(path, "PATCH", data);
      if (currentList(base, filter, assigned)) listRequest.current++;
      if (currentSelection(base, selected)) {
        detailRequest.current++;
        const patch = (c: Conversation) => ({
          ...c,
          ...(data.status ? { status: data.status } : {}),
          ...(data.assigned_to !== undefined
            ? { assigned_to: data.assigned_to || null }
            : {}),
          ...(data.tags ? { tags: data.tags } : {}),
        });
        setActiveSnapshot((c) => (c?.id === selected ? patch(c) : c));
        setConversations((cs) =>
          cs.map((c) => (c.id === selected ? patch(c) : c)),
        );
      }
      await Promise.all([load(), loadSelected(), loadMessages()]);
    });
  const tagEditor = (
    <form
      className="tag-editor flex gap-2 mt-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (tag.trim())
          run(async () => {
            await api(path, "PATCH", {
              tags: [...new Set([...(active?.tags || []), tag.trim()])],
            });
            if (currentSelection(base, selected)) setTag("");
            await Promise.all([load(), loadSelected()]);
          });
      }}
    >
      <Input
        aria-label="Add tag"
        placeholder="Add a tag…"
        className="h-7 text-xs max-w-40"
        value={tag}
        onChange={(e) => setTag(e.target.value)}
        maxLength={40}
      />
      <Button
        size="sm"
        variant="ghost"
        className="h-7"
        disabled={busy || !tag.trim()}
      >
        Add tag
      </Button>
    </form>
  );
  const visibleConversations = conversations.filter(
    (c) =>
      (c.name + c.phone).toLowerCase().includes(search.toLowerCase()) &&
      (!unreadOnly || c.unread > 0),
  );
  return (
    <section
      className={`inbox-grid ${selected ? "selected" : ""} ${detailsVisible ? "" : "details-hidden"}`}
      aria-label="Shared inbox"
    >
      <aside className="inbox-views" aria-label="Inbox views">
        <div className="inbox-views-title">Team Inbox</div>
        <div className="inbox-views-caption">Channel</div>
        <div className="inbox-channel">
          <WhatsAppIcon size={14} />
          WhatsApp
        </div>
        <div className="inbox-views-caption mt-6!">Conversations</div>
        <nav aria-label="Conversation views">
          {[
            { label: "All chats", status: "", assignment: "" },
            { label: "Active chats", status: "open", assignment: "" },
            { label: "Assigned to me", status: "open", assignment: "me" },
            { label: "Unassigned", status: "open", assignment: "unassigned" },
          ].map((item) => (
            <button
              key={item.label}
              className={`inbox-view ${!unreadOnly && filter === item.status && assigned === item.assignment ? "active" : ""}`}
              aria-pressed={
                !unreadOnly &&
                filter === item.status &&
                assigned === item.assignment
              }
              onClick={() => {
                setFilter(item.status);
                setAssigned(item.assignment);
                setUnreadOnly(false);
                setSelected("");
              }}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </aside>
      <div className="thread-list border-r flex flex-col min-h-0">
        <div className="list-toolbar p-3 space-y-2">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-sm font-semibold" aria-label="Team Inbox">
                {unreadOnly
                  ? "Unread chats"
                  : filter === "open"
                    ? "Active chats"
                    : filter === "closed"
                      ? "Closed chats"
                      : "All chats"}
              </h1>
              <p className="inbox-list-count">
                {visibleConversations.length} chats ·{" "}
                {conversations.reduce((total, c) => total + c.unread, 0)} unread
              </p>
            </div>
            <div className="flex items-center gap-1">
              <Tooltip content="Search conversations" side="bottom">
                <Button
                  className="inbox-search-toggle"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Search chats"
                  aria-expanded={searchExpanded}
                  aria-controls="conversation-search"
                  onClick={() => {
                    setSearchExpanded((open) => !open);
                    if (searchExpanded) setSearch("");
                  }}
                >
                  <Search size={14} />
                </Button>
              </Tooltip>
              {toolbarAction}
            </div>
          </div>
          <div
            className={`inbox-search-row relative ${searchExpanded ? "expanded" : ""}`}
            id="conversation-search"
          >
            <Search
              size={15}
              className="absolute left-3 top-3 text-muted-foreground"
            />
            <Input
              ref={searchInput}
              aria-label="Search conversations"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search conversations"
              className="pl-9 rounded-full"
            />
          </div>
          <Tabs
            className="inbox-status-tabs"
            value={unreadOnly ? "unread" : filter}
            onValueChange={(v) => {
              setUnreadOnly(v === "unread");
              setFilter(v === "unread" ? "" : v);
              setSelected("");
            }}
          >
            <TabsList className="w-full">
              <TabsTrigger value="" className="flex-1">
                All
              </TabsTrigger>
              <TabsTrigger value="open" className="flex-1">
                Open
              </TabsTrigger>
              <TabsTrigger value="unread" className="flex-1">
                Unread
              </TabsTrigger>
              <TabsTrigger value="closed" className="flex-1">
                Closed
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <Select
            aria-label="Filter assignment"
            className="assignment-filter w-full"
            value={assigned}
            onValueChange={(value) => {
              setAssigned(value);
              setSelected("");
            }}
          >
            <SelectItem value="">All teammates</SelectItem>
            <SelectItem value="me">Assigned to me</SelectItem>
            <SelectItem value="unassigned">Unassigned</SelectItem>
          </Select>
        </div>
        <div className="list-summary">
          Showing {visibleConversations.length} chats
        </div>
        <div className="conversation-scroll flex-1">
          {loading ? (
            <p className="p-6 text-sm text-muted-foreground">
              Loading conversations…
            </p>
          ) : (
            visibleConversations.map((c) => (
              <button
                key={c.id}
                onClick={() => {
                  setActiveSnapshot(c);
                  setSelected(c.id);
                }}
                className={`conversation-row ${selected === c.id ? "active" : ""} ${c.unread > 0 ? "unread" : ""}`}
                aria-pressed={selected === c.id}
              >
                <span className="customer-avatar">
                  {c.name.slice(0, 2).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex justify-between items-center gap-2">
                    <span className="conversation-name truncate">{c.name}</span>
                    <span
                      className="conversation-agent"
                      title={
                        members.find((m) => m.id === c.assigned_to)?.email ||
                        "Unassigned"
                      }
                    >
                      <span className="truncate">
                        {members.find((m) => m.id === c.assigned_to)?.email ||
                          "Unassigned"}
                      </span>
                    </span>
                  </div>
                  <div className="conversation-preview-row">
                    <p className="conversation-preview truncate">
                      {c.last_message_direction === "outbound" &&
                        c.last_message_state === "read" && (
                          <CheckCheck
                            size={12}
                            className="inline mr-1 text-sky-500"
                          />
                        )}
                      {c.preview}
                    </p>
                    {c.unread > 0 && (
                      <span
                        className="conversation-unread"
                        aria-label={`${c.unread} unread ${c.unread === 1 ? "message" : "messages"}`}
                      >
                        {c.unread > 99 ? "99+" : c.unread}
                      </span>
                    )}
                  </div>
                  <div className="conversation-row-footer">
                    <span className={`conversation-status ${c.status}`}>
                      {c.status === "closed" ? "Closed" : "Open"}
                    </span>
                    <time
                      className="conversation-time"
                      dateTime={c.last_message_at || undefined}
                    >
                      {c.last_message_at
                        ? new Date(c.last_message_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "—"}
                    </time>
                  </div>
                </div>
              </button>
            ))
          )}
          {!loading && !visibleConversations.length && (
            <div className="p-8 text-center text-sm text-muted-foreground">
              <InboxIcon className="mx-auto mb-3" size={26} />
              <p>
                {conversations.length
                  ? "No chats match this view."
                  : "No conversations here yet."}
              </p>
              <p className="mt-2 text-xs">
                {connected
                  ? "Simulate a message to start your first conversation."
                  : "Connect WhatsApp in Workspace to get started."}
              </p>
            </div>
          )}
          {hasMoreConversations && (
            <Button
              variant="ghost"
              className="w-full"
              onClick={() =>
                run(async () => {
                  const request = listRequest.current;
                  const more = await api<Conversation[]>(
                    `${base}/conversations?status=${filter}&assigned=${assigned}&limit=50&before=${conversations.at(-1)?.id}`,
                  );
                  if (
                    request !== listRequest.current ||
                    !currentList(base, filter, assigned)
                  )
                    return;
                  setConversations((old) => [
                    ...old,
                    ...more.filter(
                      (c) => !old.some((existing) => existing.id === c.id),
                    ),
                  ]);
                  setHasMoreConversations(more.length === 50);
                })
              }
            >
              Load more conversations
            </Button>
          )}
        </div>
      </div>
      <div
        ref={activityThread}
        className="thread-detail flex flex-col min-h-0 min-w-0"
      >
        {!selected ? (
          <div className="flex flex-1 flex-col justify-center items-center text-center p-8">
            <div className="bg-muted rounded-2xl p-5 mb-5">
              <InboxIcon size={32} className="text-primary" />
            </div>
            <h3 className="font-semibold text-lg">
              A good conversation starts here
            </h3>
            <p className="text-sm text-muted-foreground mt-2 max-w-xs">
              Choose a customer on the left to see their messages and lend a
              hand.
            </p>
          </div>
        ) : (
          <>
            <ActiveChatHeader
              key={selected}
              teams={teams}
              conversation={active}
              user={user}
              members={members}
              busy={busy}
              onUpdate={update}
              onBack={() => setSelected("")}
              detailsVisible={detailsVisible}
              onToggleDetails={() => setDetailsVisible((visible) => !visible)}
              onLoadHistory={() =>
                run(async () => {
                  const history = await api<AuditEvent[]>(`${path}/audit`);
                  if (currentSelection(base, selected)) setAudit(history);
                })
              }
              history={audit}
              contactDetails={
                <ContactDetails
                  conversation={active}
                  members={members}
                  tagEditor={tagEditor}
                  notes={messages.filter((m) => m.direction === "note")}
                  onRemoveTag={(tag) =>
                    update({
                      tags: active?.tags.filter((value) => value !== tag) || [],
                    })
                  }
                  busy={busy}
                />
              }
            />
            {selected === initialConversation && firstConversationBanner}
            <p className="px-4 py-1 text-xs text-muted-foreground">
              Active chat time is estimated while this chat is in focus and
              you’ve interacted within the past minute.
            </p>
            <div className="timeline-shell relative flex-1 min-h-0">
              <div
                ref={timeline.viewport}
                onScroll={timeline.onScroll}
                className="message-timeline conversation-scroll h-full p-5"
                aria-label="Message history"
                aria-live="polite"
              >
                <div ref={timeline.content} className="space-y-4">
                  {hasMore && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          const request = messageRequest.current;
                          const older = await api<Message[]>(
                            `${path}/messages?limit=50&before=${messages.at(-1)?.id}`,
                          );
                          if (
                            request !== messageRequest.current ||
                            !currentSelection(base, selected)
                          )
                            return;
                          setMessages((old) =>
                            [
                              ...new Map(
                                [...old, ...older].map((m) => [m.id, m]),
                              ).values(),
                            ].sort((a, b) => b.position - a.position),
                          );
                          setHasMore(older.length === 50);
                        })
                      }
                    >
                      Load earlier messages
                    </Button>
                  )}
                  {loadingMessages && (
                    <p className="text-xs text-muted-foreground">
                      Loading messages…
                    </p>
                  )}
                  {[
                    ...messages.map((message) => ({
                      kind: "message" as const,
                      time: message.created_at,
                      message,
                    })),
                    ...activity.flatMap((event) => {
                      const text = activityText(event, members);
                      return text
                        ? [
                            {
                              kind: "activity" as const,
                              time: event.created_at,
                              event,
                              text,
                            },
                          ]
                        : [];
                    }),
                  ]
                    .sort(
                      (a, b) =>
                        new Date(a.time).getTime() - new Date(b.time).getTime(),
                    )
                    .map((item) => {
                      if (item.kind === "activity")
                        return (
                          <div
                            className="timeline-activity"
                            key={`activity-${item.event.id}`}
                            data-timeline-id={`activity-${item.event.id}`}
                          >
                            <span>
                              <UserRound size={13} />
                              {item.text}
                            </span>
                            <time dateTime={item.time}>
                              {new Date(item.time).toLocaleString([], {
                                month: "short",
                                day: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </time>
                          </div>
                        );
                      const m = item.message;
                      return (
                        <div
                          key={m.id}
                          data-timeline-id={`message-${m.id}`}
                          className={`flex ${m.direction === "inbound" ? "justify-start" : "justify-end"}`}
                        >
                          <div
                            className={`bubble text-sm border ${m.direction === "inbound" ? "bubble-inbound" : m.direction === "note" ? "bubble-note" : "bubble-outbound"}`}
                          >
                            {m.direction === "note" && (
                              <p className="text-[10px] font-semibold text-amber-700 mb-1">
                                PRIVATE NOTE
                              </p>
                            )}
                            {m.body}
                            {m.media_state === "pending" && (
                              <p
                                className="text-xs text-muted-foreground mt-2"
                                role="status"
                              >
                                Downloading attachment…
                              </p>
                            )}
                            {m.media_failure && (
                              <div className="text-xs text-red-700 mt-2">
                                <p>{m.media_failure}</p>
                                {m.media_state === "failed" && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="mt-2"
                                    disabled={busy || !connected}
                                    onClick={() =>
                                      run(async () => {
                                        await api(
                                          `${path}/messages/${m.id}/media/retry`,
                                          "POST",
                                        );
                                        await loadMessages();
                                      })
                                    }
                                  >
                                    Retry attachment
                                  </Button>
                                )}
                              </div>
                            )}
                            {m.media_id && (
                              <a
                                className="flex items-center gap-2 underline text-primary my-2"
                                href={`/api/v1${base}/media/${m.media_id}`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                <Paperclip size={13} />
                                Attachment
                              </a>
                            )}
                            <div className="message-meta flex items-center justify-end gap-2 mt-2 text-[10px] text-muted-foreground">
                              <time>
                                {new Date(m.created_at).toLocaleTimeString([], {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </time>
                              {m.direction === "outbound" && (
                                <span
                                  className={
                                    m.state === "failed" ? "text-red-700" : ""
                                  }
                                >
                                  {m.state === "read" && (
                                    <CheckCheck
                                      size={12}
                                      className="inline mr-1 text-primary"
                                    />
                                  )}
                                  {m.state === "uncertain"
                                    ? "Delivery uncertain"
                                    : m.state === "confirmed"
                                      ? "Confirmed by teammate"
                                      : m.state}
                                </span>
                              )}
                            </div>
                            {m.failure && (
                              <p className="text-xs text-red-700 mt-2">
                                {m.failure}
                                {m.state === "uncertain"
                                  ? " · Resolve delivery before replying"
                                  : m.state === "retrying"
                                    ? " · Retrying automatically"
                                    : " · Send a new reply to try again"}
                              </p>
                            )}
                            {m.state === "uncertain" && (
                              <ResolveDelivery
                                busy={busy}
                                onResolve={(outcome) =>
                                  run(async () => {
                                    await api(
                                      `${path}/messages/${m.id}/resolve`,
                                      "POST",
                                      { outcome, confirmed: true },
                                    );
                                    await loadMessages();
                                  })
                                }
                              />
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
              {timeline.showLatest && (
                <Button
                  type="button"
                  variant="outline"
                  className="timeline-jump"
                  onClick={timeline.jumpToLatest}
                >
                  <ArrowDown size={16} />
                  Jump to latest
                </Button>
              )}
            </div>
            <div
              className={`message-composer p-4 border-t ${note ? "note-mode" : ""} ${template ? "template-mode" : ""}`}
            >
              {media && (
                <div className="mb-2 text-xs text-primary">
                  Attachment ready{" "}
                  <button onClick={() => setMedia("")}>× Remove</button>
                </div>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (
                    !note &&
                    !template &&
                    !replyWindow(active?.last_inbound, Date.now()).open
                  )
                    return;
                  run(async () => {
                    await api(`${path}/messages`, "POST", {
                      body,
                      media_id: media,
                      note,
                      template: template?.name || "",
                      language: template?.language || "",
                      template_values: template ? templateValues : [],
                      client_key: crypto.randomUUID(),
                    });
                    if (currentSelection(base, selected)) {
                      setBody("");
                      setMedia("");
                      setTemplate(null);
                      timeline.jumpToLatest();
                    }
                    await loadMessages();
                    await load();
                    await loadSelected();
                  });
                }}
              >
                {!note && !template && active && !windowOpen && (
                  <div className="composer-policy" role="status">
                    <p>
                      The reply window has expired. Choose an approved template
                      to send a message.
                    </p>
                    {templates.length ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setShowTemplates(true)}
                      >
                        Choose template
                      </Button>
                    ) : (
                      <p>
                        No approved templates are available for this connection.
                      </p>
                    )}
                  </div>
                )}
                {!note && templates.length > 0 && showTemplates && (
                  <Select
                    aria-label="Approved template"
                    className="mb-3 w-full text-xs"
                    value={
                      template ? `${template.name}:${template.language}` : ""
                    }
                    onValueChange={(value) => {
                      const t =
                        templates.find(
                          (t) => `${t.name}:${t.language}` === value,
                        ) || null;
                      setTemplate(t);
                      setTemplateValues(t?.parameters.map(() => "") || []);
                      setBody(t?.body || "");
                      setMedia("");
                    }}
                  >
                    <SelectItem value="">Free-form reply</SelectItem>
                    {templates.map((t) => (
                      <SelectItem
                        key={t.name + t.language}
                        value={`${t.name}:${t.language}`}
                      >
                        {t.name} ({t.language}) · approved template
                      </SelectItem>
                    ))}
                  </Select>
                )}
                {template && template.parameters.length > 0 && (
                  <div
                    className="grid sm:grid-cols-2 gap-3 mb-3"
                    aria-label="Template values"
                  >
                    {template.parameters.map((parameter, index) => (
                      <label key={parameter} className="text-xs space-y-1">
                        <span>Template value {parameter}</span>
                        <Input
                          aria-label={`Template value ${parameter}`}
                          required
                          maxLength={1024}
                          disabled={busy}
                          value={templateValues[index] || ""}
                          onChange={(e) =>
                            setTemplateValues((values) =>
                              values.map((value, i) =>
                                i === index ? e.target.value : value,
                              ),
                            )
                          }
                        />
                      </label>
                    ))}
                  </div>
                )}
                <QuickReplyInput
                  key={`${base}:${selected}`}
                  base={base}
                  inputRef={replyInput}
                  note={note}
                  canManage={canManageReplies}
                  libraryOpen={quickRepliesOpen}
                  onLibraryOpenChange={setQuickRepliesOpen}
                  variables={{
                    name: active?.name || "",
                    phone: active?.phone || "",
                    "operator.first_name": user.email.split("@")[0],
                  }}
                  readOnly={!!template && !note}
                  value={template && !note ? templatePreview : body}
                  onChange={setBody}
                  onInsert={(text, attachment) => {
                    setTemplate(null);
                    setShowTemplates(false);
                    setBody(text);
                    setMedia(attachment);
                  }}
                />
                <div className="composer-footer flex justify-between items-center gap-3 mt-2">
                  <div className="composer-actions">
                    <Tooltip content="Quick replies">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Quick replies"
                        aria-expanded={quickRepliesOpen}
                        disabled={note}
                        onClick={() => setQuickRepliesOpen(true)}
                      >
                        <Zap size={17} />
                      </Button>
                    </Tooltip>
                    <Tooltip content="Message templates">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="composer-template-trigger"
                        aria-label="Message templates"
                        aria-expanded={showTemplates}
                        disabled={note || !templates.length}
                        onClick={() => setShowTemplates((visible) => !visible)}
                      >
                        <LayoutTemplate size={17} />
                      </Button>
                    </Tooltip>
                    <label className="composer-attach">
                      <Paperclip size={17} />

                      <input
                        aria-label="Attach file"
                        type="file"
                        className="sr-only"
                        accept="image/png,image/jpeg,application/pdf"
                        disabled={busy}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f)
                            run(async () => {
                              const res = await fetch(`/api/v1${base}/media`, {
                                method: "POST",
                                headers: {
                                  "Content-Type": f.type,
                                  "X-CSRF": "1",
                                },
                                body: f,
                              });
                              if (!res.ok)
                                throw new Error((await res.json()).detail);
                              const uploaded = await res.json();
                              if (currentSelection(base, selected))
                                setMedia(uploaded.id);
                            });
                        }}
                      />
                    </label>{" "}
                    <Popover.Root open={emojiOpen} onOpenChange={setEmojiOpen}>
                      <Tooltip content="Add emoji">
                        <Popover.Trigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Add emoji"
                            disabled={!!template}
                          >
                            <Smile size={17} />
                          </Button>
                        </Popover.Trigger>
                      </Tooltip>
                      <Popover.Portal>
                        <Popover.Content
                          side="top"
                          align="start"
                          sideOffset={8}
                          className="thread-dropdown grid grid-cols-4 gap-1"
                          aria-label="Choose emoji"
                        >
                          {[
                            ["😀", "Smile"],
                            ["👍", "Thumbs up"],
                            ["🙏", "Thank you"],
                            ["😊", "Happy"],
                            ["❤️", "Heart"],
                            ["✅", "Check mark"],
                            ["🎉", "Celebrate"],
                            ["👋", "Wave"],
                          ].map(([emoji, label]) => (
                            <button
                              type="button"
                              key={label}
                              className="rounded-md p-2 text-lg hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                              aria-label={label}
                              onClick={() => {
                                const input = replyInput.current;
                                const start =
                                  input?.selectionStart ?? body.length;
                                const end = input?.selectionEnd ?? body.length;
                                setBody(
                                  body.slice(0, start) +
                                    emoji +
                                    body.slice(end),
                                );
                                setEmojiOpen(false);
                                requestAnimationFrame(() => {
                                  if (currentSelection(base, selected)) {
                                    replyInput.current?.focus();
                                    replyInput.current?.setSelectionRange(
                                      start + emoji.length,
                                      start + emoji.length,
                                    );
                                  }
                                });
                              }}
                            >
                              {emoji}
                            </button>
                          ))}
                        </Popover.Content>
                      </Popover.Portal>
                    </Popover.Root>
                    <Tooltip
                      content={note ? "Switch to reply" : "Private note"}
                    >
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={note ? "Reply" : "Private note"}
                        aria-pressed={note}
                        disabled={busy}
                        onClick={() => {
                          modeDrafts.current[note ? "note" : "reply"] = {
                            body,
                            media,
                            template,
                            values: templateValues,
                            showTemplates,
                          };
                          const saved =
                            modeDrafts.current[note ? "reply" : "note"];
                          setNote(!note);
                          setTemplate(saved?.template || null);
                          setTemplateValues(saved?.values || []);
                          setShowTemplates(saved?.showTemplates || false);
                          setBody(saved?.body || "");
                          setMedia(saved?.media || "");
                          setEmojiOpen(false);
                          setQuickRepliesOpen(false);
                        }}
                      >
                        <StickyNote size={17} aria-hidden="true" />
                      </Button>
                    </Tooltip>
                  </div>
                  <Button
                    type="submit"
                    aria-label={note ? "Add note" : "Send reply"}
                    disabled={
                      busy ||
                      (!note && !template && !windowOpen) ||
                      (!note &&
                        messages.some((m) => m.state === "uncertain")) ||
                      (!body.trim() && !media && !template) ||
                      (!connected && !note) ||
                      (!!template &&
                        template.parameters.some(
                          (_, i) => !templateValues[i]?.trim(),
                        ))
                    }
                    size="sm"
                  >
                    <Send size={13} />
                    <span className="composer-send-label">
                      {note ? "Add note" : "Send"}
                    </span>
                  </Button>
                </div>
                {(!connected ||
                  note ||
                  !!template ||
                  messages.some(
                    (message) => message.state === "uncertain",
                  )) && (
                  <p className="composer-hint text-[10px] text-muted-foreground mt-2">
                    {!connected && !note
                      ? "WhatsApp is disconnected"
                      : note
                        ? "Only your team can see this"
                        : messages.some((m) => m.state === "uncertain")
                          ? "Resolve the earlier uncertain delivery before sending another reply."
                          : template
                            ? "Preview your approved template before sending."
                            : "Free-form replies are available within 24 hours of the last customer message."}
                  </p>
                )}
              </form>
            </div>
          </>
        )}
        {loadError && (
          <p role="alert" className="p-4 text-sm text-red-700">
            {loadError}
            <Button
              variant="link"
              onClick={() =>
                Promise.all([load(), loadMessages(), loadSelected()])
              }
            >
              Retry
            </Button>
          </p>
        )}
      </div>
      <aside className="contact-panel" aria-label="Customer overview">
        <div className="px-5 py-4 border-b text-xs font-semibold flex gap-2 items-center">
          <ContactRound size={15} /> Contact details
        </div>
        {active && selected ? (
          <ContactDetails
            conversation={active}
            members={members}
            tagEditor={tagEditor}
            notes={messages.filter((m) => m.direction === "note")}
            onRemoveTag={(tag) =>
              update({
                tags: active?.tags.filter((value) => value !== tag) || [],
              })
            }
            busy={busy}
          />
        ) : (
          <div className="p-6 text-center text-xs text-muted-foreground">
            <ContactRound size={28} className="mx-auto mb-3 opacity-40" />
            <p>Select a conversation to see customer details.</p>
          </div>
        )}
      </aside>
    </section>
  );
}

function ResolveDelivery({
  busy,
  onResolve,
}: {
  busy: boolean;
  onResolve: (outcome: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false),
    [checked, setChecked] = useState(false),
    [outcome, setOutcome] = useState("received");
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        setChecked(false);
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="mt-2">
          Resolve delivery
        </Button>
      </DialogTrigger>
      <InboxDialogContent>
        <DialogHeader>
          <DialogTitle>Confirm message outcome</DialogTitle>
          <DialogDescription>
            The provider response was lost. Check the recipient or provider
            records first. Sending again without checking can duplicate a
            message.
          </DialogDescription>
        </DialogHeader>
        <div className="inbox-dialog-body space-y-4">
          <label className="block space-y-2 text-sm">
            Verified outcome
            <Select
              aria-label="Verified delivery outcome"
              className="w-full"
              value={outcome}
              onValueChange={(value) => setOutcome(value)}
            >
              <SelectItem value="received">
                Recipient confirmed receipt
              </SelectItem>
              <SelectItem value="not_sent">Confirmed not sent</SelectItem>
            </Select>
          </label>
          <label className="flex gap-2 text-sm items-start">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
            />
            I checked the recipient or provider records
          </label>
        </div>
        <Button
          disabled={busy || !checked}
          onClick={async () => {
            await onResolve(outcome);
            setOpen(false);
          }}
        >
          Record verified outcome
        </Button>
      </InboxDialogContent>
    </Dialog>
  );
}

function ContactDetails({
  conversation: c,
  members,
  tagEditor,
  notes = [],
  onRemoveTag,
  busy = false,
}: {
  conversation: Conversation | undefined;
  members: Member[];
  tagEditor?: ReactNode;
  notes?: Message[];
  onRemoveTag?: (tag: string) => void;
  busy?: boolean;
}) {
  if (!c) return null;
  return (
    <div className="contact-overview">
      <div className="contact-identity flex items-center gap-3">
        <span className="customer-avatar size-10!">
          {c.name.slice(0, 2).toUpperCase()}
        </span>
        <h3 className="text-sm font-semibold break-words">{c.name}</h3>
      </div>
      <details className="contact-card" open>
        <summary className="contact-card-heading">
          <ContactRound size={13} />
          Contact info
        </summary>
        <dl className="contact-facts">
          <dt>Display name</dt>
          <dd>{c.name}</dd>
          <dt>Phone</dt>
          <dd>+{c.phone}</dd>
          <dt>Channel</dt>
          <dd className="flex items-center gap-1.5">
            <WhatsAppIcon size={12} className="text-primary" />
            WhatsApp
          </dd>
        </dl>
      </details>
      <details className="contact-card" open>
        <summary className="contact-card-heading">
          <UserRound size={13} />
          Contact attributes
        </summary>
        <dl className="contact-facts">
          <dt>Status</dt>
          <dd className="capitalize flex gap-1.5 items-center">
            <CircleCheck size={13} className="text-primary" />
            {c.status}
          </dd>
          <dt>Assigned to</dt>
          <dd className="break-all">
            {members.find((m) => m.id === c.assigned_to)?.email || "Unassigned"}
          </dd>
          <dt>Last message</dt>
          <dd>
            {c.last_message_at
              ? new Date(c.last_message_at).toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
                })
              : "No messages yet"}
          </dd>
        </dl>
      </details>
      <details className="contact-card" open>
        <summary className="contact-card-heading">Tags</summary>
        <div className="flex flex-wrap gap-1.5">
          {c.tags.length ? (
            c.tags.map((t) => (
              <button
                type="button"
                key={t}
                disabled={busy}
                aria-label={`Remove tag ${t}`}
                onClick={() => onRemoveTag?.(t)}
              >
                <Badge variant="outline" className="text-[10px]">
                  {t} ×
                </Badge>
              </button>
            ))
          ) : (
            <span className="text-xs text-muted-foreground">No tags added</span>
          )}
        </div>
        {tagEditor}
      </details>
      <details className="contact-card">
        <summary className="contact-card-heading">
          <StickyNote size={13} />
          Private notes
        </summary>
        {notes.length ? (
          notes.map((note) => (
            <div key={note.id} className="contact-note">
              <p>{note.body || "Attachment"}</p>
              <time dateTime={note.created_at}>
                {new Date(note.created_at).toLocaleString()}
              </time>
            </div>
          ))
        ) : (
          <p className="text-xs text-muted-foreground">No notes added yet</p>
        )}
      </details>
    </div>
  );
}
