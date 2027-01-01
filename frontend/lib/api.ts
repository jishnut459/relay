import type { Window } from "./availability";
import { sessionSignal } from "./session";

export type InboxCounts = {
  all: number;
  open: number;
  unread: number;
  closed: number;
  badge: number;
};
export async function api<T = void>(
  path: string,
  method = "GET",
  body?: unknown,
  /** Gives up after this many milliseconds. The server may still have acted. */
  timeout?: number,
): Promise<T> {
  if (timeout === undefined) return call(path, method, body, sessionSignal);
  const limit = new AbortController();
  const stop = () => limit.abort();
  if (sessionSignal.aborted) stop();
  sessionSignal.addEventListener("abort", stop);
  const timer = setTimeout(stop, timeout);
  try {
    return await call(path, method, body, limit.signal);
  } finally {
    clearTimeout(timer);
    sessionSignal.removeEventListener("abort", stop);
  }
}
async function call<T>(
  path: string,
  method: string,
  body: unknown,
  signal: AbortSignal,
): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    method,
    headers: { "Content-Type": "application/json", "X-CSRF": "1" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const problem = await response
      .json()
      .catch(() => ({ detail: response.statusText }));
    throw Object.assign(
      new Error(problem.detail || `Request failed (${response.status})`),
      { status: response.status },
    );
  }
  return response.status === 204 ||
    response.headers.get("content-length") === "0"
    ? (undefined as T)
    : await response.text().then((t) => (t ? JSON.parse(t) : undefined));
}
export type User = { id: string; email: string };
export type Workspace = {
  id: string;
  /** Stands for the workspace in addresses. */
  number: number;
  name: string;
  role: "owner" | "admin" | "agent";
  profile: { business?: string; timezone?: string; team_done?: boolean };
};
export type Member = User & {
  role: string;
  available: boolean;
  name?: string;
  offline: boolean;
  offline_until: string | null;
  work_hours: Window[] | null;
  team_ids?: string[];
};
export type Team = {
  id: string;
  name: string;
  is_default: boolean;
  user_ids: string[];
};
export type Invitation = {
  id: string;
  name: string;
  email: string;
  role: string;
  work_hours: Window[] | null;
  team_ids: string[];
  expires_at: string;
  status: "pending" | "expired";
};
export type InvitationPreview = {
  name: string;
  email: string;
  role: string;
  workspace: string;
  expires_at: string;
};
export type Connection = {
  status: string;
  mode?: string;
  local: boolean;
  phone_id?: string;
  waba_id?: string;
  /** Meta refuses messages for a payment problem. Agents do not get this. */
  payment_blocked?: boolean;
  account_type?: "dedicated" | "coexistence";
  history_sync?: "pending" | "complete" | "declined" | "failed";
};
export type MetaSetup = {
  local: boolean;
  ready: boolean;
  signup_ready: boolean;
  checks: { id: string; label: string; ready: boolean }[];
};
export type ContactInsights = {
  since: string | null;
  times: number;
  resolved: number;
  reply_seconds: number | null;
  last_helped: { name: string; at: string } | null;
};
export type Conversation = {
  id: string;
  /** Stands for the chat in addresses. Counts within the workspace. */
  number: number;
  name: string;
  phone: string;
  status: string;
  assigned_to: string | null;
  team_id?: string | null;
  unread: number;
  tags: string[];
  last_inbound: string;
  updated_at: string;
  last_message_at: string | null;
  last_message_direction: "inbound" | "outbound" | null;
  last_message_state: string | null;
  preview: string;
};
export type Message = {
  position: number;
  id: string;
  direction: string;
  body: string;
  state: string;
  failure: string;
  media_id: string | null;
  media_type?: string | null;
  /** In bytes. */
  media_size?: number | null;
  media_state: "" | "pending" | "ready" | "failed" | "unsupported";
  media_failure: string;
  client_key?: string | null;
  simulated_template?: boolean;
  /** The parts of a sent template. Null for any other message. */
  template_layout?: SentTemplate | null;
  details?: MessageDetails | null;
  /** The message that this one replies to. */
  quoted?: QuotedMessage | null;
  created_at: string;
};
/** What a customer's message holds besides its text. */
export type MessageDetails = {
  file_name?: string;
  /** Recorded in WhatsApp, rather than a sound file. */
  voice?: boolean;
  location?: {
    latitude: number;
    longitude: number;
    name: string;
    address: string;
  };
  contacts?: { name: string; phones: string[] }[];
};
/** Without an id, the original is not in this chat. */
export type QuotedMessage = {
  id: string | null;
  direction: string;
  body: string;
};
export type SentTemplate = {
  place?: { name: string; address: string };
  header: string;
  body: string;
  footer: string;
  buttons: { type: TemplateButton["type"]; text: string }[];
};
export type TemplateButton = {
  type: "QUICK_REPLY" | "URL" | "PHONE_NUMBER" | "COPY_CODE";
  text?: string;
  url?: string;
  phone_number?: string;
  example?: string;
};
export type FileFormat = "IMAGE" | "VIDEO" | "DOCUMENT";
/** A location header shows a map. Each send names the place. */
export type HeaderFormat = FileFormat | "LOCATION";
/** Keyed like the values of a send: location.name, .address and .position. */
export type Place = Record<string, string>;
/** Sends a file as the raw request body; api() only sends JSON. */
export async function uploadMedia(base: string, file: File): Promise<string> {
  const response = await fetch(`/api/v1${base}/media`, {
    method: "POST",
    headers: { "Content-Type": file.type, "X-CSRF": "1" },
    body: file,
    signal: sessionSignal,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.detail || "Could not upload.");
  return result.id;
}
/** How Relay groups templates. Meta never receives it. */
export type Purpose =
  "orders" | "appointments" | "payments" | "offers" | "festivals" | "feedback";
export type Definition = {
  name: string;
  language: string;
  category: "UTILITY" | "MARKETING";
  header_format?: HeaderFormat;
  header_media_id?: string;
  header: string;
  body: string;
  footer: string;
  buttons: TemplateButton[];
  parameter_format: "NAMED" | "POSITIONAL";
  examples: Record<string, string>;
  /** Fills in a location header in the inbox. Meta never receives it. */
  usual_place?: Place;
  purpose?: Purpose;
};
export type Template = {
  name: string;
  language: string;
  header_format?: HeaderFormat;
  sample_media_id?: string;
  usual_place?: Place;
  /** Samples of numbered variables, shown as placeholders only. */
  hints?: Record<string, string>;
  header: string;
  header_parameter: string;
  body: string;
  footer: string;
  buttons: TemplateButton[];
  parameters: string[];
  parameter_format: "NAMED" | "POSITIONAL";
  category: string;
  version: string;
  simulated: boolean;
  purpose?: Purpose;
  /** How often this workspace has sent it. Only the inbox list has it. */
  uses?: number;
};
export type LibraryEntry = Template & {
  id: string;
  draft_id?: string;
  revision?: number;
  examples?: Record<string, string>;
  status: string;
  rejection?: string;
  unsupported?: string;
  notice?: string;
  editable: boolean;
  can_retry: boolean;
  deletable?: boolean;
};
