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
  ArrowLeft,
  CheckCheck,
  Inbox as InboxIcon,
  Paperclip,
  Send,
  StickyNote,
  UserRound,
  History,
  Search,
  ContactRound,
  CircleCheck,
  Headset,
  Bot,
  LayoutTemplate,
} from "lucide-react";
import { Select, SelectItem } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip } from "@/components/ui/tooltip";
import { WhatsAppIcon } from "@/components/ui/whatsapp-icon";
import { activityText, type AuditEvent } from "@/lib/activity";
import {
  Dialog,
  DialogContent,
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
} from "@/lib/api";
type Run = (f: () => Promise<void>) => Promise<void>;
export function Inbox({
  base,
  user,
  members,
  revision,
  connected,
  run,
  busy,
  toolbarAction,
}: {
  base: string;
  user: User;
  members: Member[];
  revision: number;
  connected: boolean;
  run: Run;
  busy: boolean;
  toolbarAction?: ReactNode;
}) {
  const [conversations, setConversations] = useState<Conversation[]>([]),
    [selected, setSelected] = useState(""),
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
  useEffect(() => {
    if (searchExpanded) searchInput.current?.focus();
  }, [searchExpanded]);
  useEffect(() => {
    setTemplateValues(template?.parameters.map(() => "") || []);
  }, [template]);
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
    setMedia("");
    setTemplate(null);
    setTag("");
    setNote(false);
    setShowTemplates(false);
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
  const messageArea = useRef<HTMLDivElement>(null);
  const latestMessage = messages[0]?.id;
  const latestActivity = activity[0]?.id;
  useEffect(() => {
    if (messageArea.current)
      messageArea.current.scrollTop = messageArea.current.scrollHeight;
  }, [latestActivity]);
  useEffect(() => {
    if (messageArea.current)
      messageArea.current.scrollTop = messageArea.current.scrollHeight;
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
      if (request === detailRequest.current && currentSelection(base, selected))
        setLoadError((e as Error).message);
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
    tags?: string[];
    auto?: boolean;
    takeover?: boolean;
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
            ? { assigned_to: data.assigned_to || null, human: true }
            : {}),
          ...(data.tags ? { tags: data.tags } : {}),
          ...(data.takeover ? { human: true } : {}),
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
      className={`inbox-grid ${selected ? "selected" : ""}`}
      aria-label="Shared inbox"
    >
      <aside className="inbox-views" aria-label="Inbox views">
        <div className="inbox-views-title">Team Inbox</div>
        <div className="inbox-views-caption">Channel</div>
        <div className="inbox-channel">
          <WhatsAppIcon size={14} />
          WhatsApp
          <CircleCheck size={12} className="ml-auto" />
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
              {toolbarAction && (
                <Tooltip content="Simulate message" side="bottom">
                  <span>{toolbarAction}</span>
                </Tooltip>
              )}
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
                    <span className="conversation-agent">
                      {c.human ? <Headset size={11} /> : <Bot size={11} />}
                      {members.find((m) => m.id === c.assigned_to)?.email ||
                        (c.human ? "Unassigned" : "Bot")}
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
      <div className="thread-detail flex flex-col min-h-0 min-w-0">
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
            <header className="thread-header border-b p-4 flex gap-3 items-center">
              <Button
                variant="ghost"
                size="icon"
                className="thread-back"
                aria-label="Back to conversations"
                onClick={() => setSelected("")}
              >
                <ArrowLeft size={17} />
              </Button>
              <span className="customer-avatar hidden sm:grid">
                {(active?.name || "C").slice(0, 2).toUpperCase()}
              </span>
              <div className="flex-1 min-w-0">
                <h2 className="font-semibold truncate">
                  {active?.name || "Conversation"}
                </h2>
                <p className="text-xs text-muted-foreground mt-1">
                  +{active?.phone} ·{" "}
                  {active?.human ? "Human support" : "Bot available"}
                </p>
              </div>
              <Select
                aria-label="Assign agent"
                value={active?.assigned_to || ""}
                onValueChange={(value) => update({ assigned_to: value })}
                className="max-w-44 py-1 text-xs"
              >
                <SelectItem value="">Unassigned</SelectItem>
                {members.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.id === user.id ? "You" : m.email}
                    {m.available ? "" : " (away)"}
                  </SelectItem>
                ))}
              </Select>
              <Dialog>
                <DialogTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Contact details"
                    className="contact-details-trigger"
                  >
                    <ContactRound size={17} />
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle>Contact details</DialogTitle>
                    <DialogDescription>
                      Customer and conversation overview.
                    </DialogDescription>
                  </DialogHeader>
                  <ContactDetails
                    conversation={active}
                    members={members}
                    tagEditor={tagEditor}
                    notes={messages.filter((m) => m.direction === "note")}
                  />
                </DialogContent>
              </Dialog>
              <Dialog>
                <DialogTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Conversation history"
                    onClick={() =>
                      run(async () => {
                        const history = await api<typeof audit>(
                          `${path}/audit`,
                        );
                        if (currentSelection(base, selected)) setAudit(history);
                      })
                    }
                  >
                    <History size={17} />
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Conversation history</DialogTitle>
                    <DialogDescription>
                      Assignment, status and message activity.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="max-h-96 overflow-auto space-y-3">
                    {audit.map((a) => (
                      <div key={a.id} className="text-xs border-b pb-3">
                        <p className="break-all">{a.action}</p>
                        <p className="text-muted-foreground mt-1">
                          {new Date(a.created_at).toLocaleString()}
                        </p>
                      </div>
                    ))}
                  </div>
                </DialogContent>
              </Dialog>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() =>
                  update({
                    status: active?.status === "closed" ? "open" : "closed",
                  })
                }
              >
                {active?.status === "closed" ? "Reopen" : "Close"}
              </Button>
            </header>
            <div className="thread-tools flex flex-wrap items-center gap-2">
              <UserRound size={14} className="text-muted-foreground" />

              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => update({ auto: true })}
              >
                Auto assign
              </Button>
              {!active?.human && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    update({ takeover: true, assigned_to: user.id })
                  }
                >
                  Take over
                </Button>
              )}
              <div className="ml-auto flex gap-1">
                {active?.tags.map((t) => (
                  <Badge
                    variant="secondary"
                    key={t}
                    className="cursor-pointer"
                    onClick={() =>
                      update({ tags: active.tags.filter((x) => x !== t) })
                    }
                  >
                    {t} ×
                  </Badge>
                ))}
              </div>
            </div>

            <div
              ref={messageArea}
              className="message-timeline conversation-scroll flex-1 p-5 space-y-4"
              aria-label="Message history"
              aria-live="polite"
            >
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
            <div
              className={`message-composer p-4 border-t ${note ? "note-mode" : ""}`}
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
                    }
                    await loadMessages();
                    await load();
                    await loadSelected();
                  });
                }}
              >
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
                <Textarea
                  readOnly={!!template && !note}
                  aria-label={note ? "Private note" : "Reply message"}
                  placeholder={
                    note
                      ? "Leave a note for your teammates…"
                      : "Type your message here…"
                  }
                  value={template && !note ? templatePreview : body}
                  onChange={(e) => setBody(e.target.value)}
                  maxLength={4096}
                  className={note ? "bg-amber-50" : ""}
                />
                <div className="composer-footer flex justify-between items-center gap-3 mt-2">
                  <div className="composer-actions flex items-center gap-1">
                    <Button
                      type="button"
                      variant={note ? "ghost" : "secondary"}
                      size="sm"
                      onClick={() => setNote(false)}
                    >
                      Reply
                    </Button>
                    <Button
                      type="button"
                      aria-label="Private note"
                      variant={note ? "secondary" : "ghost"}
                      size="sm"
                      onClick={() => {
                        setNote(true);
                        setTemplate(null);
                        setBody("");
                      }}
                    >
                      <StickyNote size={13} />
                      Notes
                    </Button>
                    {!note && templates.length > 0 && (
                      <Tooltip content="Message templates">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Message templates"
                          aria-expanded={showTemplates}
                          onClick={() =>
                            setShowTemplates((visible) => !visible)
                          }
                        >
                          <LayoutTemplate size={16} />
                        </Button>
                      </Tooltip>
                    )}
                    <label className="ml-auto text-xs flex gap-2 items-center cursor-pointer text-muted-foreground">
                      <Paperclip size={15} />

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
                    </label>
                  </div>

                  <Button
                    type="submit"
                    disabled={
                      busy ||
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
                    {note ? "Add note" : "Send reply"}
                    <Send size={13} />
                  </Button>
                </div>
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
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Confirm message outcome</DialogTitle>
          <DialogDescription>
            The provider response was lost. Check the recipient or provider
            records first. Sending again without checking can duplicate a
            message.
          </DialogDescription>
        </DialogHeader>
        <label className="space-y-2 text-sm">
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
        <Button
          disabled={busy || !checked}
          onClick={async () => {
            await onResolve(outcome);
            setOpen(false);
          }}
        >
          Record verified outcome
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function ContactDetails({
  conversation: c,
  members,
  tagEditor,
  notes = [],
}: {
  conversation: Conversation | undefined;
  members: Member[];
  tagEditor?: ReactNode;
  notes?: Message[];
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
          <dt>Support</dt>
          <dd>{c.human ? "Human support" : "Automation"}</dd>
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
              <Badge key={t} variant="outline" className="text-[10px]">
                {t}
              </Badge>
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
