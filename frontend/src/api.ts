import type { AuthUser, LoginStep, SecurityState, ManagedUser, AppConfig, Bootstrap, Chat, ChatContext, ChatDetail, Feedback, Message, PcStatus, Settings } from "./types";

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

let unauthorizedHandler: (() => void) | null = null;

export const setUnauthorizedHandler = (handler: (() => void) | null): void => {
  unauthorizedHandler = handler;
};

const toError = async (response: Response): Promise<ApiError> => {
  let message = `Fehler ${response.status}`;
  try {
    const data = (await response.json()) as { error?: unknown };
    if (typeof data.error === "string") message = data.error;
  } catch {
    message = response.statusText || message;
  }
  return new ApiError(message, response.status);
};

const request = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
  const headers = new Headers(init.headers);
  if (init.body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(`/api${path}`, { ...init, headers, credentials: "same-origin" });
  if (response.status === 401 && !path.startsWith("/auth/")) unauthorizedHandler?.();
  if (!response.ok) throw await toError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
};

const json = (body: unknown): { method: string; body: string } => ({ method: "POST", body: JSON.stringify(body) });

export const api = {
  confirmPriorityNotice: () => request<void>("/notice/priority", { method: "POST" }),
  rate: (id: number, rating: number) => request<void>(`/messages/${id}/rating`, json({ rating })),
  feedback: () => request<Feedback[]>("/admin/feedback"),
  resolveFeedback: (messageId: number, resolved: boolean) =>
    request<void>(`/admin/feedback/${messageId}`, { method: "PATCH", body: JSON.stringify({ resolved }) }),
  pcStatus: () => request<PcStatus>("/pc/status"),
  pcWake: () => request<PcStatus>("/pc/wake", { method: "POST" }),
  pcTyping: () => request<void>("/pc/typing", { method: "POST" }),
  context: (id: string) => request<ChatContext>(`/chats/${id}/context`),
  me: () => request<{ authenticated: boolean }>("/auth/me"),
  login: (email: string, password: string) => request<LoginStep>("/auth/login", json({ email, password })),
  verifyCode: (email: string, code: string, challenge: string, remember: boolean) =>
    request<{ ok: true; user: AuthUser }>("/auth/verify", json({ email, code, challenge, remember })),
  security: () => request<SecurityState>("/auth/security"),
  forgetDevices: () => request<{ ok: true }>("/auth/devices/forget", { method: "POST" }),
  totpSetup: (password: string) => request<{ secret: string; uri: string; qr: string }>("/auth/totp/setup", json({ password })),
  totpEnable: (code: string) => request<{ recoveryCodes: string[] }>("/auth/totp/enable", json({ code })),
  totpDisable: (password: string, code: string) => request<{ ok: true }>("/auth/totp/disable", json({ password, code })),
  resetSecondFactor: (id: number) => request<{ ok: true }>(`/admin/users/${id}/reset-second-factor`, { method: "POST" }),
  forgot: (email: string) => request<{ ok: true }>("/auth/forgot", json({ email })),
  resetPassword: (token: string, password: string) => request<{ ok: true }>("/auth/reset", json({ token, password })),
  changePassword: (current: string, next: string) => request<{ ok: true }>("/auth/password", json({ current, next })),
  resetUserPassword: (id: number) => request<{ ok: true; link: string }>(`/admin/users/${id}/reset-password`, { method: "POST" }),
  unlockUser: (id: number) => request<{ ok: true }>(`/admin/users/${id}/unlock`, { method: "POST" }),
  inviteUser: (id: number) => request<{ ok: true }>(`/admin/users/${id}/invite`, { method: "POST" }),
  logout: () => request<{ ok: true }>("/auth/logout", { method: "POST" }),
  logoutAll: () => request<{ ok: true }>("/auth/logout-all", { method: "POST" }),
  users: () => request<ManagedUser[]>("/admin/users"),
  addUser: (email: string, role: "admin" | "user") => request<ManagedUser>("/admin/users", json({ email, role })),
  setRole: (id: number, role: "admin" | "user") =>
    request<ManagedUser>(`/admin/users/${id}`, { method: "PATCH", body: JSON.stringify({ role }) }),
  removeUser: (id: number) => request<void>(`/admin/users/${id}`, { method: "DELETE" }),
  config: () => request<AppConfig>("/config"),
  settings: () => request<Settings>("/settings"),
  saveSettings: (settings: Partial<Settings>) =>
    request<Settings>("/settings", { method: "PUT", body: JSON.stringify(settings) }),
  listChats: (query = "") => request<Chat[]>(`/chats${query ? `?q=${encodeURIComponent(query)}` : ""}`),
  createChat: () => request<Chat>("/chats", { method: "POST" }),
  getChat: (id: string) => request<ChatDetail>(`/chats/${id}`),
  updateChat: (id: string, patch: { title?: string; pinned?: boolean }) =>
    request<Chat>(`/chats/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteChat: (id: string) => request<void>(`/chats/${id}`, { method: "DELETE" }),
  stop: (id: string) => request<{ stopped: boolean }>(`/chats/${id}/stop`, { method: "POST" }),
};

let early: Promise<Bootstrap> | null = null;

const fetchBootstrap = (): Promise<Bootstrap> => {
  const match = /^\/c\/([0-9a-f-]{36})/i.exec(window.location.pathname);
  return request<Bootstrap>(`/bootstrap${match ? `?chat=${match[1]}` : ""}`);
};

export const prefetchBootstrap = (): void => {
  early = fetchBootstrap();
  early.catch(() => undefined);
};

export const loadBootstrap = (): Promise<Bootstrap> => {
  const pending = early;
  early = null;
  return pending ?? fetchBootstrap();
};

export interface StreamHandlers {
  onUser?: (message: Message) => void;
  onDelta?: (text: string) => void;
  onThinking?: (text: string) => void;
  onDone?: (payload: { message: Message; chat: Chat }) => void;
  onStopped?: (payload: { message: Message | null; chat: Chat | null }) => void;
  onError?: (message: string) => void;
}

const dispatch = (event: string, data: unknown, handlers: StreamHandlers): boolean => {
  switch (event) {
    case "user":
      handlers.onUser?.(data as Message);
      return false;
    case "delta":
      handlers.onDelta?.((data as { text: string }).text);
      return false;
    case "thinking":
      handlers.onThinking?.((data as { text: string }).text);
      return false;
    case "done":
      handlers.onDone?.(data as { message: Message; chat: Chat });
      return true;
    case "stopped":
      handlers.onStopped?.(data as { message: Message | null; chat: Chat | null });
      return true;
    case "error":
      handlers.onError?.((data as { message: string }).message);
      return true;
    default:
      return false;
  }
};

export const streamRequest = async (
  path: string,
  body: unknown,
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<boolean> => {
  const response = await fetch(`/api${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
    signal,
  });
  if (response.status === 401) unauthorizedHandler?.();
  if (!response.ok || !response.body) throw await toError(response);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let terminal = false;

  const handleBlock = (block: string): void => {
    let event = "message";
    const dataLines: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith(":")) continue;
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).replace(/^ /, ""));
    }
    if (dataLines.length === 0) return;
    const finished = dispatch(event, JSON.parse(dataLines.join("\n")), handlers);
    if (finished) terminal = true;
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      handleBlock(buffer.slice(0, boundary));
      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf("\n\n");
    }
  }
  if (buffer.trim()) handleBlock(buffer);
  return terminal;
};
