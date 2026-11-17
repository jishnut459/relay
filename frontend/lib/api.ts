export async function api<T = void>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    method,
    headers: { "Content-Type": "application/json", "X-CSRF": "1" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const problem = await response
      .json()
      .catch(() => ({ detail: response.statusText }));
    throw new Error(problem.detail || `Request failed (${response.status})`);
  }
  return response.status === 204 ||
    response.headers.get("content-length") === "0"
    ? (undefined as T)
    : await response.text().then((t) => (t ? JSON.parse(t) : undefined));
}
export type User = { id: string; email: string };
export type Workspace = {
  id: string;
  name: string;
  role: "owner" | "admin" | "agent";
  profile: { business?: string; timezone?: string; team_done?: boolean };
};
export type Member = User & { role: string; available: boolean };
export type Connection = {
  status: string;
  mode?: string;
  local: boolean;
  phone_id?: string;
};
export type MetaSetup = {
  local: boolean;
  ready: boolean;
  checks: { id: string; label: string; ready: boolean }[];
};
export type Conversation = {
  id: string;
  name: string;
  phone: string;
  status: string;
  assigned_to: string | null;
  unread: number;
  human: boolean;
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
  media_state: "" | "pending" | "ready" | "failed" | "unsupported";
  media_failure: string;
  created_at: string;
};
export type Template = {
  name: string;
  language: string;
  body: string;
  footer: string;
  parameters: string[];
};
