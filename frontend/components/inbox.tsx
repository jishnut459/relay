"use client";
import {
  SentTemplateButtons,
  SentTemplateText,
} from "@/components/sent-template";
import { formatted } from "@/components/whatsapp-text";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import {
  MessagesSquare,
  Paperclip,
  Send,
  Lock,
  UserRound,
  Search,
  ContactRound,
  Zap,
  Smile,
  PencilSparkles,
  LayoutTemplate,
  ArrowDown,
  Check,
  Plus,
} from "lucide-react";
import { Select, SelectItem } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/ui/skeleton";
import { ConversationBones, MessageBones } from "@/components/loading";
import { ContactDetails } from "@/components/contact-details";
import dynamic from "next/dynamic";
import { hasTicks, MessageTicks } from "@/components/ui/message-ticks";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip } from "@/components/ui/tooltip";
import { ActiveChatHeader } from "@/components/active-chat-header";
import { useAgentChatActivity } from "@/components/use-agent-chat-activity";
import { QuickReplyInput } from "@/components/quick-reply-input";
import { InboxDialogContent } from "@/components/inbox-dialog";
import {
  ProofreadPanel,
  proofreadLabel,
  useProofread,
} from "@/components/proofread";
import { SuggestedTemplates, TemplateMenu } from "@/components/template-menu";
import { TemplateReply } from "@/components/template-reply";
import { useApprovedTemplates } from "@/components/use-approved-templates";
import { useBackLayer } from "@/components/use-back-layer";
import { useScreen, useTouchSizes } from "@/components/use-screen";
import { useVisualViewport } from "@/components/use-visual-viewport";
import { useInboxFocus } from "@/components/use-inbox-focus";
import { useInboxScroll } from "@/components/use-inbox-scroll";
import { replyWindow } from "@/lib/reply-window";
import { canSend } from "@/lib/composer";
import { sessionSignal } from "@/lib/session";
import {
  accept,
  editedAt,
  edit,
  emptyDraft,
  keyFor,
  setMode,
  undoStart,
  unsettled,
  unsentReply,
  type Content,
  type Mode,
  type Sending,
} from "@/lib/drafts";
import {
  acceptFills,
  closeTemplate,
  editFill,
  fillKey,
  fillState,
  lastWrote,
  openTemplate,
  startFill,
  templateMessage,
  unsettledKey,
} from "@/lib/template-fills";
import type { useDrafts } from "@/components/use-drafts";
import { Popover } from "@/components/ui/overlays";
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
  uploadMedia,
  type Template,
  type User,
  type Member,
  type ContactInsights,
  type Conversation,
  type Message,
  type Team,
  type InboxCounts,
  type Workspace,
} from "@/lib/api";
type Run = (f: () => Promise<void>) => Promise<void>;
// The emoji list is large, so it loads the first time the picker opens.
const EmojiPicker = dynamic(() => import("@/components/emoji-picker"), {
  ssr: false,
});

function waited(ms: number) {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / 1440)}d`;
}

const SEND_TIMEOUT = 30_000;
const noAnswer =
  "Relay did not answer. If your message is still here, press Send again. It will not be sent twice.";

export function Inbox({
  base,
  user,
  members,
  revision,
  connected,
  canManageReplies,
  role,
  run,
  busy,
  toolbarAction,
  selected,
  onSelect,
  onClose,
  firstConversation,
  firstConversationBanner,
  draftStore,
  request: inboxRequest = api,
  onChatOpenChange,
}: {
  base: string;
  user: User;
  members: Member[];
  revision: number;
  connected: boolean;
  canManageReplies: boolean;
  role: Workspace["role"];
  run: Run;
  busy: boolean;
  toolbarAction?: ReactNode;
  /** The open chat, or empty for the list alone. */
  selected: string;
  onSelect: (chat: Conversation) => void;
  /** Closes the open chat. */
  onClose: () => void;
  /** The chat that shows `firstConversationBanner`. */
  firstConversation?: string;
  firstConversationBanner?: ReactNode;
  draftStore: ReturnType<typeof useDrafts>;
  request?: typeof api;
  /** Also reports false when the inbox leaves the page. */
  onChatOpenChange?: (open: boolean) => void;
}) {
  const [conversations, setConversations] = useState<Conversation[]>([]),
    [messages, setMessages] = useState<Message[]>([]),
    [filter, setFilter] = useState("open"),
    [assigned, setAssigned] = useState("me"),
    [unassigned, setUnassigned] = useState(0),
    [counts, setCounts] = useState<InboxCounts | null>(null),
    [search, setSearch] = useState(""),
    [searchExpanded, setSearchExpanded] = useState(false),
    [loading, setLoading] = useState(true),
    [loadingMessages, setLoadingMessages] = useState(false),
    [showTemplates, setShowTemplates] = useState(false),
    // Why the list opened by itself, as when a template changed meanwhile.
    [templateNotice, setTemplateNotice] = useState(""),
    [templateError, setTemplateError] = useState(""),
    [slashOpen, setSlashOpen] = useState(false),
    [quickRepliesOpen, setQuickRepliesOpen] = useState(false),
    [detailsVisible, setDetailsVisible] = useState(true),
    // The sheet behind "+", which phones have instead of the row of tools.
    [addOpen, setAddOpen] = useState(false),
    [emojiOpen, setEmojiOpen] = useState(false),
    [hasMore, setHasMore] = useState(false),
    [hasMoreConversations, setHasMoreConversations] = useState(false),
    [loadError, setLoadError] = useState(""),
    [unavailable, setUnavailable] = useState(false),
    [audit, setAudit] = useState<AuditEvent[]>([]),
    [auditLoading, setAuditLoading] = useState(false),
    [actionError, setActionError] = useState(""),
    [activity, setActivity] = useState<AuditEvent[]>([]),
    [tag, setTag] = useState("");
  // Agents only ever see their own chats.
  const agent = role === "agent";
  const listQuery = useCallback(
    (status: string, assignment: string) =>
      `${base}/conversations?status=${status === "unread" ? "" : status}&assigned=${assignment}&limit=50${status === "unread" ? "&unread=true" : ""}`,
    [base],
  );
  const searchInput = useRef<HTMLInputElement>(null);
  const replyInput = useRef<HTMLTextAreaElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const emojiSheet = useRef<HTMLDivElement>(null);
  const emojiPicked = useRef(false);
  const screen = useScreen();
  const phone = screen === "phone";
  const [lastPhone, setLastPhone] = useState(phone);
  if (phone !== lastPhone) {
    setLastPhone(phone);
    // Other screens have a row of tools and a popover instead.
    setAddOpen(false);
    setEmojiOpen(false);
  }
  const touch = useTouchSizes();
  useVisualViewport(!!selected && touch);
  const { list: chatList, heading } = useInboxFocus(busy, selected, phone);
  useLayoutEffect(() => {
    onChatOpenChange?.(!!selected);
    return () => onChatOpenChange?.(false);
  }, [selected, onChatOpenChange]);
  const chat = draftStore.drafts[selected] ?? emptyDraft;
  const note = chat.mode === "note";
  const { body, media } = chat[chat.mode];
  const chatFills = draftStore.fills[selected];
  const filling = chatFills?.open;
  // Set when a template was just chosen here, so its first gap takes the focus.
  const justChosen = useRef(false);
  const composer = useRef<HTMLDivElement>(null);
  const templateTrigger = useRef<Element | null>(null);
  // A draft write names its chat, so it stays valid after another one opens.
  const writeDraft = (change: Partial<Content>) =>
    draftStore.update((d) => edit(d, selected, chat.mode, change));
  const proofread = useProofread({
    request: inboxRequest,
    base,
    place: `${selected}:${chat.mode}`,
    text: body,
    onChange: (body) => writeDraft({ body }),
  });
  const [teams, setTeams] = useState<Team[]>([]);
  useEffect(() => {
    let current = true;
    inboxRequest<Team[]>(`${base}/teams`)
      .then((value) => {
        if (current) setTeams(value);
      })
      .catch((e) => {
        if (current) setLoadError(e.message);
      });
    return () => {
      current = false;
    };
  }, [base, revision, inboxRequest]);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (searchExpanded) searchInput.current?.focus();
  }, [searchExpanded]);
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
    setUnavailable(false);
    setLoading(true);
    return invalidateList;
  }, [base, filter, assigned, invalidateList]);
  useLayoutEffect(() => {
    invalidateSelection();
    setMessages([]);
    setHasMore(false);
    setTag("");
    setShowTemplates(false);
    setTemplateNotice("");
    setTemplateError("");
    setSlashOpen(false);
    setQuickRepliesOpen(false);
    setAddOpen(false);
    setEmojiOpen(false);
    setAudit([]);
    setAuditLoading(false);
    setActionError("");
    setActivity([]);
    setLoadError("");
    if (selected) setUnavailable(false);
    setActiveSnapshot((c) => (c?.id === selected ? c : null));
    setLoadingMessages(!!selected);
    return invalidateSelection;
  }, [base, selected, invalidateSelection]);
  const active =
      (activeSnapshot?.id === selected ? activeSnapshot : undefined) ||
      conversations.find((c) => c.id === selected),
    path = `${base}/conversations/${selected}`;
  const activityThread = useAgentChatActivity(
    active && inboxRequest === api ? path : undefined,
  );
  const latestMessage = messages[0]?.id;
  const latestActivity = activity[0]?.id;
  const timeline = useInboxScroll(
    `${base}:${selected}`,
    `${latestMessage}:${latestActivity}:${messages.length}:${activity.length}`,
  );
  const windowOpen = replyWindow(active?.last_inbound, now).open;
  // Only a template can reach the customer now, so there is no reply box.
  const repliesClosed = !!active && !windowOpen;
  const canProofread = proofread.enabled && (note || !repliesClosed);
  if (repliesClosed && quickRepliesOpen) setQuickRepliesOpen(false);
  const catalog = useApprovedTemplates(
    base,
    inboxRequest,
    connected && (showTemplates || slashOpen || (repliesClosed && !note)),
  );
  const uncertain = messages.some((m) => m.state === "uncertain");
  const composerHint = note
    ? "Only your team can see this"
    : !connected
      ? "WhatsApp is disconnected"
      : uncertain
        ? "Resolve the earlier uncertain delivery before sending another reply."
        : "";
  const draftState = {
    busy,
    note,
    windowOpen,
    uncertain,
    connected,
    body,
    media,
  };
  useEffect(() => {
    if (selected && latestMessage)
      inboxRequest(path, "PATCH", { read: true }).catch((e) => {
        if (currentSelection(base, selected) && e.status !== 404)
          setLoadError(e.message);
      });
  }, [selected, latestMessage, path, base, currentSelection, inboxRequest]);
  const load = useCallback(async () => {
    if (!currentList(base, filter, assigned)) return;
    const request = ++listRequest.current;
    try {
      setLoadError("");
      const [cs, totals, waiting] = await Promise.all([
        inboxRequest<Conversation[]>(listQuery(filter, assigned)),
        inboxRequest<InboxCounts>(
          `${base}/conversations/counts?assigned=${assigned}`,
        ),
        !agent && assigned === "me"
          ? inboxRequest<InboxCounts>(
              `${base}/conversations/counts?assigned=unassigned`,
            )
          : null,
      ]);
      if (
        request !== listRequest.current ||
        !currentList(base, filter, assigned)
      )
        return;
      setConversations(cs);
      setCounts(totals);
      setUnassigned(waiting?.open ?? 0);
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
  }, [base, filter, assigned, agent, listQuery, currentList, inboxRequest]);
  const closeChat = useRef(onClose);
  useLayoutEffect(() => {
    closeChat.current = onClose;
  });
  const loadSelected = useCallback(async () => {
    if (!selected || !currentSelection(base, selected)) return;
    const request = ++detailRequest.current;
    try {
      const conversation = await inboxRequest<Conversation>(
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
          closeChat.current();
          setActiveSnapshot(null);
          setMessages([]);
          setUnavailable(true);
        } else setLoadError((e as Error).message);
      }
    }
  }, [base, selected, currentSelection, inboxRequest]);
  // Clears a message whose response was lost once it shows up in the chat.
  const settle = useRef<(recent: Message[]) => void>(() => {});
  useLayoutEffect(() => {
    settle.current = (recent) => {
      const keys = recent.map((m) => m.client_key);
      if (accept(draftStore.drafts, selected, keys) !== draftStore.drafts)
        keepCursor(() => draftStore.update((d) => accept(d, selected, keys)));
      draftStore.updateFills((f) => acceptFills(f, selected, keys));
    };
  });
  const loadMessages = useCallback(async () => {
    if (!selected || !currentSelection(base, selected)) return;
    const request = ++messageRequest.current;
    try {
      const [ms, history] = await Promise.all([
        inboxRequest<Message[]>(
          `${base}/conversations/${selected}/messages?limit=50`,
        ),
        inboxRequest<AuditEvent[]>(
          `${base}/conversations/${selected}/audit?activity=true`,
        ),
      ]);
      if (
        request !== messageRequest.current ||
        !currentSelection(base, selected)
      )
        return;
      settle.current(ms);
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
        currentSelection(base, selected) &&
        ![403, 404].includes((e as Error & { status?: number }).status || 0)
      )
        setLoadError((e as Error).message);
    } finally {
      if (
        request === messageRequest.current &&
        currentSelection(base, selected)
      )
        setLoadingMessages(false);
    }
  }, [selected, base, currentSelection, inboxRequest]);
  useEffect(() => {
    load();
  }, [load, revision]);
  useEffect(() => {
    loadMessages();
    loadSelected();
  }, [loadMessages, loadSelected, revision]);
  /** `run` for actions that a sheet offers, as it hides the page's alert. */
  const runInSheet: Run = (action) => {
    setActionError("");
    return run(async () => {
      try {
        await action();
      } catch (e) {
        if (currentSelection(base, selected))
          setActionError((e as Error).message);
        throw e;
      }
    });
  };
  /**
   * Call as the file chooser opens. The chat and mode can change before a file is
   * chosen, and closing the chat removes the input, so React would miss the event.
   */
  const chooseFile = (input: HTMLInputElement) => {
    const id = selected,
      mode = chat.mode;
    const attach = (media: string) =>
      draftStore.update((d) => edit(d, id, mode, { media }));
    // Replaces the handler of an earlier chooser that was cancelled.
    input.onchange = () => {
      const f = input.files?.[0];
      input.value = "";
      if (f)
        run(async () => {
          if (inboxRequest !== api) {
            const uploaded = await inboxRequest<{
              id: string;
            }>(base + "/media", "POST", f);
            attach(uploaded.id);
            return;
          }
          const res = await fetch(`/api/v1${base}/media`, {
            method: "POST",
            headers: {
              "Content-Type": f.type,
              "X-CSRF": "1",
            },
            body: f,
            signal: sessionSignal,
          });
          if (!res.ok) throw new Error((await res.json()).detail);
          const uploaded = await res.json();
          attach(uploaded.id);
        });
    };
  };
  const update = (data: {
    status?: string;
    assigned_to?: string;
    team_id?: string;
    tags?: string[];
    auto?: boolean;
  }) =>
    runInSheet(async () => {
      listRequest.current++;
      detailRequest.current++;
      await inboxRequest(path, "PATCH", data);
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
  /** Removing sent text from the start of the box must not move the cursor. */
  function keepCursor(removeSent: () => void) {
    const box = replyInput.current;
    if (!box || box !== document.activeElement) return removeSent();
    const { value, selectionStart, selectionEnd } = box;
    flushSync(removeSent);
    const removed = value.length - box.value.length;
    if (removed > 0)
      box.setSelectionRange(
        Math.max(0, selectionStart - removed),
        Math.max(0, selectionEnd - removed),
      );
  }
  /** Sends a message that can be sent again with the same key without a repeat. */
  async function post(message: {
    client_key: string;
    [field: string]: unknown;
  }) {
    try {
      await inboxRequest(`${path}/messages`, "POST", message, SEND_TIMEOUT);
    } catch (e) {
      // Only an answer from the server has a status.
      throw (e as { status?: number }).status ? e : new Error(noAnswer);
    }
  }
  /** Whether the server has the message sent with this key. */
  async function arrived(key: string) {
    try {
      const recent = await inboxRequest<Message[]>(
        `${path}/messages?limit=50`,
        "GET",
        undefined,
        SEND_TIMEOUT,
      );
      return recent.some((m) => m.client_key === key);
    } catch (e) {
      throw (e as { status?: number }).status ? e : new Error(noAnswer);
    }
  }
  /**
   * The text changed after a send whose response was lost. If that message did
   * arrive, sending the new text would repeat it, so the person looks again.
   */
  async function checkEarlier(id: string, mode: Mode, earlier: Sending) {
    let found = false;
    try {
      found = await arrived(earlier.key);
    } catch (e) {
      draftStore.update((d) => undoStart(d, id, mode, earlier));
      throw e;
    }
    if (!found) return;
    keepCursor(() =>
      draftStore.update((d) =>
        accept(undoStart(d, id, mode, earlier), id, [earlier.key]),
      ),
    );
    void loadMessages();
    throw new Error(
      "Your earlier message was sent after all. Check what is left in the box, then press Send.",
    );
  }
  function switchComposerMode(nextNote: boolean) {
    if (nextNote === note) return;

    draftStore.update((d) => setMode(d, selected, nextNote ? "note" : "reply"));
    setShowTemplates(false);
    setEmojiOpen(false);
    setQuickRepliesOpen(false);
  }

  function openTemplates() {
    // The sheet behind "+" goes away, and so does whatever was pressed in it.
    templateTrigger.current = addOpen
      ? addButton.current
      : document.activeElement;
    switchComposerMode(false);
    setAddOpen(false);
    setTemplateNotice("");
    setShowTemplates(true);
  }
  function chooseTemplate(template: Template) {
    justChosen.current = true;
    setShowTemplates(false);
    setTemplateNotice("");
    setTemplateError("");
    draftStore.updateFills((f) =>
      openTemplate(
        f,
        selected,
        template,
        active?.name && active.name !== active.phone ? active.name : "",
      ),
    );
  }
  function leaveTemplate() {
    setTemplateError("");
    draftStore.updateFills((f) => closeTemplate(f, selected));
  }
  async function sendTemplate(template: Template) {
    const id = selected,
      { version } = template,
      fill = chatFills?.fills[version];
    if (!fill || uncertain || !connected || !fillState(template, fill).ready)
      return;
    if (!draftStore.claimSend(id, "template")) return;
    const key = fillKey(fill),
      earlier = unsettledKey(fill);
    setTemplateError("");
    try {
      // As with replies: other values must not repeat a message that arrived.
      if (earlier && (await arrived(earlier))) {
        draftStore.updateFills((f) => acceptFills(f, id, [earlier]));
        void loadMessages();
        throw new Error(
          "Your earlier template was sent after all. Check whether this one is still needed.",
        );
      }
      draftStore.updateFills((f) => startFill(f, id, version, key));
      await post({ ...templateMessage(template, fill), client_key: key });
      draftStore.updateFills((f) => acceptFills(f, id, [key]));
      if (currentSelection(base, id)) timeline.jumpToLatest();
      void Promise.all([loadMessages(), load(), loadSelected()]);
    } catch (e) {
      const { message, status } = e as Error & { status?: number };
      const changed = status === 409 && message.includes("Template changed");
      if (changed) {
        draftStore.updateFills((f) => closeTemplate(f, id));
        void catalog.refresh();
      }
      if (!currentSelection(base, id)) return;
      if (!changed) return setTemplateError(message);
      templateTrigger.current = null;
      setTemplateNotice(
        "This template changed, so nothing was sent. Choose it again.",
      );
      setShowTemplates(true);
    } finally {
      draftStore.finishSend(id, "template");
    }
  }
  function openQuickReplies() {
    switchComposerMode(false);
    setAddOpen(false);
    setQuickRepliesOpen(true);
  }
  // Back closes the template first, then the chat.
  useBackLayer(!!filling && phone, leaveTemplate, !!filling);
  const wasFilling = useRef<{ chat: string; open: boolean }>(null);
  useEffect(() => {
    const before = wasFilling.current;
    wasFilling.current = { chat: selected, open: !!filling };
    justChosen.current = false;
    // The gaps have gone, and the focus with them. A tap leaves it alone, as
    // focus on the reply box would open the keyboard.
    if (before?.chat !== selected || !before.open || filling || showTemplates)
      return;
    if (document.activeElement === document.body)
      (touch
        ? composer.current?.querySelector<HTMLElement>("button")
        : (replyInput.current ??
          composer.current?.querySelector<HTMLElement>(
            ".composer-closed button",
          ))
      )?.focus({ preventScroll: true });
  }, [selected, filling, showTemplates, touch]);
  function insertEmoji(emoji: string) {
    const input = replyInput.current;
    const start = input?.selectionStart ?? body.length;
    const end = input?.selectionEnd ?? body.length;
    writeDraft({ body: body.slice(0, start) + emoji + body.slice(end) });
    emojiPicked.current = true;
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
  }

  const [insights, setInsights] = useState<{
    path: string;
    data: ContactInsights;
  }>();
  useEffect(() => {
    if (!selected) return;
    let current = true;
    inboxRequest<ContactInsights>(`${path}/insights`)
      .then((data) => {
        // The preview has no history to report.
        if (current && data?.times) setInsights({ path, data });
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [inboxRequest, path, selected, active?.status, active?.last_message_at]);
  const customer = {
    insights: insights?.path === path ? insights.data : undefined,
    now,
  };
  const tagEditor = (
    <form
      className="tag-editor flex gap-2 mt-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (tag.trim())
          runInSheet(async () => {
            await inboxRequest(path, "PATCH", {
              tags: [...new Set([...(active?.tags || []), tag.trim()])],
            });
            if (currentSelection(base, selected)) setTag("");
            await Promise.all([load(), loadSelected()]);
          });
      }}
    >
      <Input
        aria-label="Add tag"
        autoFocus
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
  const visibleConversations = conversations.filter((c) =>
    (c.name + c.phone).toLowerCase().includes(search.toLowerCase()),
  );
  const loadAlert = loadError && (
    <p role="alert" className="p-4 text-sm text-red-700">
      {loadError}
      <Button
        variant="link"
        onClick={() => Promise.all([load(), loadMessages(), loadSelected()])}
      >
        Retry
      </Button>
    </p>
  );
  return (
    <section
      className={`inbox-grid ${selected ? "selected" : ""} ${detailsVisible ? "" : "details-hidden"}`}
      aria-label="Shared inbox"
    >
      <div className="thread-list border-r flex flex-col min-h-0">
        <div className="list-toolbar p-3 space-y-2">
          <div className="flex items-center justify-between">
            <h1 ref={heading} tabIndex={-1} className="text-sm font-semibold">
              Team Inbox
            </h1>
            <div className="flex items-center gap-1">
              {!agent && (
                <Select
                  aria-label="Filter assignment"
                  className="assignment-filter"
                  value={assigned}
                  onValueChange={(value) => {
                    setAssigned(value);
                    if (selected) onClose();
                  }}
                >
                  <SelectItem value="me">Mine</SelectItem>
                  <SelectItem value="unassigned">Unassigned</SelectItem>
                  <SelectItem value="">Everyone</SelectItem>
                </Select>
              )}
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
            value={filter}
            onValueChange={(v) => {
              setFilter(v);
              if (selected) onClose();
            }}
          >
            <TabsList className="w-full">
              {(
                [
                  ["", "All", counts?.all],
                  ["open", "Open", counts?.open],
                  ["unread", "Unread", counts?.unread],
                  ["closed", "Closed", counts?.closed],
                ] as const
              ).map(([value, label, count]) => (
                <TabsTrigger key={label} value={value} className="flex-1">
                  {label}
                  {count !== undefined && (
                    <span className="tab-count">
                      {count > 99 ? "99+" : count}
                    </span>
                  )}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
        {!agent && assigned === "me" && unassigned > 0 && (
          <button
            type="button"
            className="unassigned-notice"
            onClick={() => {
              setAssigned("unassigned");
              setFilter("open");
              if (selected) onClose();
            }}
          >
            {unassigned} unassigned {unassigned === 1 ? "chat" : "chats"}
          </button>
        )}
        {/* Stays mounted: a status added together with its text can go unread. */}
        <p role="status" className="chat-unavailable">
          {unavailable && "This chat is no longer available to you."}
        </p>
        {/* Shown only where the thread pane, with its own copy, is hidden. */}
        <div className="list-load-error">{loadAlert}</div>
        <div ref={chatList} className="conversation-scroll flex-1">
          {loading ? (
            <Loading label="Loading conversations…">
              <ConversationBones />
            </Loading>
          ) : (
            visibleConversations.map((c) => {
              // The open chat shows its draft in the composer.
              const draft =
                selected === c.id ? "" : unsentReply(draftStore.drafts, c.id);
              return (
                <button
                  key={c.id}
                  data-chat={c.id}
                  onClick={() => {
                    setActiveSnapshot(c);
                    if (selected !== c.id) onSelect(c);
                  }}
                  className={`conversation-row ${selected === c.id ? "active" : ""} ${c.unread > 0 ? "unread" : ""}`}
                  aria-pressed={selected === c.id}
                >
                  <span className="customer-avatar">
                    {c.name.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex justify-between items-center gap-2">
                      <span className="conversation-name truncate">
                        {c.name}
                      </span>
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
                        {draft ? (
                          <>
                            <span className="conversation-draft">Draft:</span>{" "}
                            {draft}
                          </>
                        ) : (
                          <>
                            {c.last_message_direction === "outbound" &&
                              hasTicks(c.last_message_state ?? "") && (
                                <span className="mr-1">
                                  <MessageTicks state={c.last_message_state!} />
                                </span>
                              )}
                            {formatted(c.preview ?? "")}
                          </>
                        )}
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
                      {c.status === "open" &&
                        c.last_message_direction === "inbound" &&
                        c.last_message_at && (
                          <span className="conversation-waiting">
                            Waiting{" "}
                            {waited(now - Date.parse(c.last_message_at))}
                          </span>
                        )}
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
              );
            })
          )}
          {!loading && !visibleConversations.length && (
            <div className="p-8 text-center text-sm text-muted-foreground">
              <MessagesSquare className="mx-auto mb-3" size={26} />
              <p>
                {conversations.length
                  ? "No chats match this view."
                  : assigned === "me"
                    ? "No chats assigned to you."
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
                  const more = await inboxRequest<Conversation[]>(
                    `${listQuery(filter, assigned)}&before=${conversations.at(-1)?.id}`,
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
              <MessagesSquare size={32} className="text-foreground" />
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
              onBack={onClose}
              detailsVisible={detailsVisible}
              onToggleDetails={() => setDetailsVisible((visible) => !visible)}
              onLoadHistory={() =>
                runInSheet(async () => {
                  setAuditLoading(true);
                  try {
                    const history = await inboxRequest<AuditEvent[]>(
                      `${path}/audit`,
                    );
                    if (currentSelection(base, selected)) setAudit(history);
                  } finally {
                    if (currentSelection(base, selected))
                      setAuditLoading(false);
                  }
                })
              }
              history={audit}
              historyLoading={auditLoading}
              actionError={actionError}
              onClearError={() => setActionError("")}
              contactDetails={
                <ContactDetails
                  key={active?.id}
                  {...customer}
                  conversation={active}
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
            {selected === firstConversation && firstConversationBanner}
            {inboxRequest !== api && (
              <p className="px-4 py-1 text-xs text-muted-foreground">
                Preview messages are simulated.
              </p>
            )}
            <div className="timeline-shell relative flex-1 min-h-0">
              <div
                ref={timeline.viewport}
                onScroll={timeline.onScroll}
                className="message-timeline conversation-scroll h-full p-3"
                aria-label="Message history"
                aria-live="polite"
              >
                <div ref={timeline.content}>
                  {hasMore && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          const request = messageRequest.current;
                          const older = await inboxRequest<Message[]>(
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
                    <Loading label="Loading messages…">
                      <MessageBones />
                    </Loading>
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
                    .map((item, index, all) => {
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
                      const attachment = m.media_id && (
                        <a
                          className="flex items-center gap-2 underline text-primary my-2"
                          href={`/api/v1${base}/media/${m.media_id}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {m.media_type?.startsWith("image/") ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={`/api/v1${base}/media/${m.media_id}`}
                              alt="Attachment"
                              className="max-h-64 w-full rounded-md object-cover"
                            />
                          ) : (
                            <>
                              <Paperclip size={13} />
                              Attachment
                            </>
                          )}
                        </a>
                      );
                      const before = all[index - 1];
                      // Follow-ups from the same side share one sender label.
                      const grouped =
                        before?.kind === "message" &&
                        before.message.direction === m.direction;
                      return (
                        <div
                          key={m.id}
                          data-timeline-id={`message-${m.id}`}
                          className={`message-row flex ${grouped ? "grouped" : ""} ${m.direction === "inbound" ? "justify-start" : m.direction === "note" ? "justify-center" : "justify-end"}`}
                        >
                          <div
                            className={`bubble text-sm border ${m.direction === "inbound" ? "bubble-inbound" : m.direction === "note" ? "bubble-note" : "bubble-outbound"}`}
                          >
                            <p
                              className={grouped ? "sr-only" : "bubble-sender"}
                            >
                              {m.direction === "note" ? (
                                <>
                                  <Lock size={14} aria-hidden="true" />
                                  <span>Private note</span>
                                  <span className="bubble-note-hint">
                                    Only your team can see this
                                  </span>
                                </>
                              ) : m.direction === "inbound" ? (
                                active?.name || "Customer"
                              ) : (
                                "Team reply"
                              )}
                            </p>
                            {m.template_layout ? (
                              <>
                                {attachment}
                                <SentTemplateText
                                  template={m.template_layout}
                                />
                              </>
                            ) : (
                              formatted(m.body)
                            )}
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
                                        await inboxRequest(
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
                            {!m.template_layout && attachment}
                            <div className="message-meta flex items-center gap-1 text-muted-foreground">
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
                                  {hasTicks(m.state) ? (
                                    <MessageTicks state={m.state} />
                                  ) : m.state === "uncertain" ? (
                                    "Delivery uncertain"
                                  ) : m.state === "confirmed" ? (
                                    "Confirmed by teammate"
                                  ) : (
                                    m.state
                                  )}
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
                                    : m.failure.includes("Choose a template")
                                      ? ""
                                      : m.failure.includes("payment problem")
                                        ? agent
                                          ? " · Tell a workspace admin, who can fix it in Meta"
                                          : " · Fix the payment in Meta, then send it again"
                                        : " · Send a new reply to try again"}
                              </p>
                            )}
                            {m.state === "failed" &&
                              m.failure.includes("Choose a template") && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="link"
                                  className="px-0"
                                  onClick={openTemplates}
                                >
                                  Choose another template
                                </Button>
                              )}
                            {m.simulated_template && (
                              <p className="mt-1 text-xs text-muted-foreground">
                                Simulated delivery
                              </p>
                            )}
                            {m.state === "uncertain" && (
                              <ResolveDelivery
                                busy={busy}
                                onResolve={(outcome) =>
                                  run(async () => {
                                    await inboxRequest(
                                      `${path}/messages/${m.id}/resolve`,
                                      "POST",
                                      { outcome, confirmed: true },
                                    );
                                    await loadMessages();
                                  })
                                }
                              />
                            )}
                            {m.template_layout && (
                              <SentTemplateButtons
                                buttons={m.template_layout.buttons}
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
            <TemplateMenu
              key={`${base}:${selected}:templates`}
              phone={phone}
              open={showTemplates}
              onOpenChange={setShowTemplates}
              anchor={composer}
              returnFocus={() =>
                templateTrigger.current?.isConnected
                  ? (templateTrigger.current as HTMLElement)
                  : (composer.current?.querySelector<HTMLElement>(
                      ".composer-template-trigger",
                    ) ?? null)
              }
              catalog={catalog}
              connected={connected}
              canManage={canManageReplies}
              notice={templateNotice}
              onChoose={chooseTemplate}
            />
            <Dialog open={addOpen} onOpenChange={setAddOpen}>
              <InboxDialogContent
                side="bottom"
                className="more-sheet"
                finalFocus={() =>
                  // The next dialog takes the focus itself.
                  emojiOpen || showTemplates || quickRepliesOpen
                    ? false
                    : (addButton.current ?? true)
                }
              >
                <DialogHeader>
                  <DialogTitle>Add to message</DialogTitle>
                </DialogHeader>
                <div className="inbox-dialog-body">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      fileInput.current?.click();
                      setAddOpen(false);
                    }}
                  >
                    <Paperclip aria-hidden="true" />
                    Attach file
                  </button>
                  <button type="button" disabled={busy} onClick={openTemplates}>
                    <LayoutTemplate aria-hidden="true" />
                    Message templates
                  </button>
                  {!repliesClosed && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={openQuickReplies}
                    >
                      <Zap aria-hidden="true" />
                      Quick replies
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      emojiPicked.current = false;
                      setAddOpen(false);
                      setEmojiOpen(true);
                    }}
                  >
                    <Smile aria-hidden="true" />
                    Add emoji
                  </button>
                </div>
              </InboxDialogContent>
            </Dialog>
            <Dialog open={phone && emojiOpen} onOpenChange={setEmojiOpen}>
              <InboxDialogContent
                ref={emojiSheet}
                side="bottom"
                initialFocus={emojiSheet}
                finalFocus={() =>
                  (emojiPicked.current
                    ? replyInput.current
                    : addButton.current) ?? true
                }
              >
                <DialogHeader>
                  <DialogTitle>Add emoji</DialogTitle>
                </DialogHeader>
                <EmojiPicker sheet onPick={insertEmoji} />
              </InboxDialogContent>
            </Dialog>
            <div
              ref={composer}
              className={`message-composer p-4 border-t ${note && !filling ? "note-mode" : ""}`}
            >
              {filling && chatFills.fills[filling.version] && (
                <TemplateReply
                  key={`${selected}:${filling.version}`}
                  base={base}
                  template={filling}
                  fill={chatFills.fills[filling.version]}
                  focusFirst={justChosen.current}
                  hint={
                    !connected
                      ? "WhatsApp is disconnected"
                      : uncertain
                        ? "Resolve the earlier uncertain delivery before sending another reply."
                        : ""
                  }
                  error={templateError}
                  sending={draftStore.isSending(selected, "template")}
                  onChange={(part) => {
                    setTemplateError("");
                    draftStore.updateFills((f) =>
                      editFill(f, selected, filling.version, part),
                    );
                  }}
                  onUpload={async (file) => {
                    const media =
                      inboxRequest === api
                        ? await uploadMedia(base, file)
                        : (
                            await inboxRequest<{ id: string }>(
                              `${base}/media`,
                              "POST",
                              file,
                            )
                          ).id;
                    draftStore.updateFills((f) =>
                      editFill(f, selected, filling.version, { media }),
                    );
                  }}
                  onClose={leaveTemplate}
                  onSend={() => void sendTemplate(filling)}
                />
              )}
              {!filling && media && (note || !repliesClosed) && (
                <div className="composer-attachment mb-2 text-xs text-primary">
                  Attachment ready{" "}
                  <button onClick={() => writeDraft({ media: "" })}>
                    × Remove
                  </button>
                </div>
              )}
              <form
                hidden={!!filling}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (
                    !canSend({
                      ...draftState,
                      windowOpen: replyWindow(active?.last_inbound, Date.now())
                        .open,
                    })
                  )
                    return;
                  const id = selected,
                    mode = chat.mode,
                    sent = chat[mode],
                    key = keyFor(sent),
                    earlier = unsettled(sent);
                  // Held with the drafts, so it outlives a visit to another page.
                  if (!draftStore.startSend(id, mode, key)) return;
                  // Send is disabled next. A tap must not reopen a phone's keyboard.
                  const { submitter } = e.nativeEvent as SubmitEvent;
                  if (submitter?.matches(":focus-visible"))
                    replyInput.current?.focus();
                  run(async () => {
                    try {
                      if (earlier) await checkEarlier(id, mode, earlier);
                      await post({
                        body: sent.body,
                        media_id: sent.media,
                        note: mode === "note",
                        client_key: key,
                      });
                      keepCursor(() =>
                        draftStore.update((d) => accept(d, id, [key])),
                      );
                      if (currentSelection(base, selected))
                        timeline.jumpToLatest();
                      await loadMessages();
                      await load();
                      await loadSelected();
                    } finally {
                      draftStore.finishSend(id, mode);
                    }
                  });
                }}
              >
                {phone && !note && composerHint && (
                  <p className="composer-policy">{composerHint}</p>
                )}
                {canProofread && (
                  <ProofreadPanel
                    proofread={proofread}
                    inputRef={replyInput}
                    touch={touch}
                  />
                )}
                <div className="composer-box">
                  <div
                    className="composer-mode"
                    role="group"
                    aria-label="Message type"
                  >
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-pressed={!note}
                      disabled={busy}
                      onClick={() => switchComposerMode(false)}
                    >
                      Reply
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-pressed={note}
                      disabled={busy}
                      onClick={() => switchComposerMode(true)}
                    >
                      <Lock size={14} aria-hidden="true" />
                      Private note
                    </Button>
                    {phone && note && (
                      <p className="composer-team-only">{composerHint}</p>
                    )}
                    {phone && canProofread && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="proofread-button ml-auto"
                        data-hint={proofread.hint || undefined}
                        aria-label={proofreadLabel(proofread)}
                        aria-expanded={!!proofread.shown}
                        disabled={!body.trim()}
                        onClick={proofread.start}
                      >
                        <PencilSparkles size={18} />
                      </Button>
                    )}
                  </div>
                  {active && repliesClosed && !note ? (
                    <div className="composer-closed">
                      <div role="status">
                        <p className="font-semibold">
                          {active.last_inbound
                            ? `${active.name || active.phone} last wrote ${lastWrote(active.last_inbound, now)}`
                            : `${active.name || active.phone} has not written yet`}
                        </p>
                        <p>
                          {active.last_inbound
                            ? "After 24 hours WhatsApp only allows an approved template."
                            : "Until they do, WhatsApp only allows an approved template."}
                          {(body.trim() || media) &&
                            " Your unfinished reply is kept for when they write again."}
                        </p>
                      </div>
                      {connected && (
                        <SuggestedTemplates
                          catalog={catalog}
                          canManage={canManageReplies}
                          onChoose={chooseTemplate}
                          onAll={openTemplates}
                        />
                      )}
                    </div>
                  ) : (
                    <>
                      <QuickReplyInput
                        request={inboxRequest}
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
                        readOnly={false}
                        value={body}
                        onChange={(body) => writeDraft({ body })}
                        onEditAt={(start) =>
                          draftStore.update((d) =>
                            editedAt(d, selected, chat.mode, start),
                          )
                        }
                        onInsert={(text, attachment) => {
                          setShowTemplates(false);
                          writeDraft({ body: text, media: attachment });
                        }}
                        // A template cannot be mixed with a file or other text.
                        templates={connected && !media ? catalog : undefined}
                        onSlash={setSlashOpen}
                        onTemplate={(template) => {
                          writeDraft({ body: "" });
                          chooseTemplate(template);
                        }}
                      />
                      <div className="composer-footer flex justify-between items-center gap-3">
                        <div className="composer-actions">
                          {phone && (
                            <Button
                              ref={addButton}
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label="Add to message"
                              aria-haspopup="dialog"
                              onClick={() => setAddOpen(true)}
                            >
                              <Plus />
                            </Button>
                          )}
                          {!phone && (
                            <>
                              {!repliesClosed && (
                                <Tooltip content="Quick replies">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label="Quick replies"
                                    aria-expanded={quickRepliesOpen}
                                    disabled={busy}
                                    onClick={openQuickReplies}
                                  >
                                    <Zap size={17} />
                                  </Button>
                                </Tooltip>
                              )}
                              <Tooltip content="Message templates">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  className="composer-template-trigger"
                                  aria-label="Message templates"
                                  aria-expanded={showTemplates}
                                  disabled={busy}
                                  onClick={() =>
                                    showTemplates
                                      ? setShowTemplates(false)
                                      : openTemplates()
                                  }
                                >
                                  <LayoutTemplate size={17} />
                                </Button>
                              </Tooltip>
                            </>
                          )}
                          {/* Always mounted, so turning the screen keeps a file that is being chosen. */}
                          <input
                            ref={fileInput}
                            id="composer-file"
                            hidden={phone}
                            aria-label="Attach file"
                            type="file"
                            className="sr-only"
                            accept="image/png,image/jpeg,application/pdf"
                            disabled={busy}
                            onClick={(e) => chooseFile(e.currentTarget)}
                          />
                          {!phone && (
                            <>
                              <label
                                className="composer-attach"
                                htmlFor="composer-file"
                              >
                                <Paperclip size={17} />
                              </label>
                              <Popover.Root
                                open={emojiOpen}
                                onOpenChange={setEmojiOpen}
                              >
                                <Tooltip content="Add emoji">
                                  <Popover.Trigger
                                    render={
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label="Add emoji"
                                      >
                                        <Smile size={17} />
                                      </Button>
                                    }
                                  />
                                </Tooltip>
                                <Popover.Portal>
                                  <Popover.Content
                                    side="top"
                                    align="start"
                                    sideOffset={8}
                                    className="z-60 outline-none"
                                    aria-label="Choose emoji"
                                  >
                                    <EmojiPicker onPick={insertEmoji} />
                                  </Popover.Content>
                                </Popover.Portal>
                              </Popover.Root>
                              {canProofread && (
                                <Tooltip content={proofreadLabel(proofread)}>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    className="proofread-button"
                                    data-hint={proofread.hint || undefined}
                                    aria-label={proofreadLabel(proofread)}
                                    aria-expanded={!!proofread.shown}
                                    disabled={!body.trim()}
                                    onClick={proofread.start}
                                  >
                                    <PencilSparkles size={17} />
                                  </Button>
                                </Tooltip>
                              )}
                            </>
                          )}
                        </div>
                        <Button
                          type="submit"
                          aria-label={note ? "Add note" : "Send reply"}
                          disabled={
                            !canSend(draftState) ||
                            draftStore.isSending(selected, chat.mode)
                          }
                          size="sm"
                        >
                          {phone && note ? <Check /> : <Send size={13} />}
                          <span className="composer-send-label">
                            {note ? "Add note" : "Send reply"}
                          </span>
                        </Button>
                      </div>
                    </>
                  )}
                </div>
                {!phone && composerHint && (
                  <p className="composer-hint text-[10px] text-muted-foreground mt-2">
                    {composerHint}
                  </p>
                )}
              </form>
            </div>
          </>
        )}
        {loadAlert}
      </div>
      <aside className="contact-panel" aria-label="Customer overview">
        <div className="px-5 py-4 border-b text-xs font-semibold flex gap-2 items-center">
          <ContactRound size={15} /> Contact details
        </div>
        {active && selected ? (
          <ContactDetails
            key={active.id}
            {...customer}
            conversation={active}
            onAddNote={() => {
              // A template or the expired window can hide the text box.
              flushSync(() => {
                leaveTemplate();
                switchComposerMode(true);
              });
              document
                .querySelector<HTMLTextAreaElement>(
                  ".message-composer textarea",
                )
                ?.focus();
            }}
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
      <DialogTrigger
        render={
          <Button size="sm" variant="outline" className="mt-2">
            Resolve delivery
          </Button>
        }
      />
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
              className="accent-primary"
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
