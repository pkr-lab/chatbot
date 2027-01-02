export interface Chat {
  id: string;
  title: string;
  pinned: number;
  created_at: number;
  updated_at: number;
}

export interface Message {
  id: number;
  chat_id: string;
  role: "user" | "assistant";
  content: string;
  thinking: string | null;
  stop_reason: string | null;
  model: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  created_at: number;
  sources: string | null;
  rating: number | null;
}

export interface Feedback {
  message_id: number;
  question: string;
  answer: string;
  sources: string | null;
  created_at: number;
  resolved_at: number | null;
}

export interface ChatDetail {
  chat: Chat;
  messages: Message[];
  busy: boolean;
}

export interface AppConfig {
  showThinking: boolean;
  maxMessageChars: number;
  commands: string[];
}

export interface PcStatus {
  state: "off" | "starting" | "ready";
  error: string | null;
}

export interface Settings {
  customInstructions: string;
}

export interface ChatContext {
  usedTokens: number;
  windowTokens: number;
  historyMessages: number;
  totalMessages: number;
  historyChars: number;
  maxHistoryChars: number;
}

export interface AuthUser {
  id: number;
  email: string;
  role: "admin" | "user";
}

export interface ManagedUser extends AuthUser {
  created_at: number;
  last_login: number | null;
  has_password: boolean;
  second_factor: "mail" | "totp";
  locked_until: number | null;
}

export interface Bootstrap {
  user: AuthUser;
  config: AppConfig;
  settings: Settings;
  priorityNotice: boolean;
  chats: Chat[];
  detail: (ChatDetail & { context: ChatContext }) | null;
}

export interface AuthStatus {
  required: boolean;
  authenticated: boolean;
}

export interface StreamState {
  chatId: string;
  text: string;
  thinking: string;
}

export interface ChatError {
  chatId: string;
  message: string;
}

export type LoginStep =
  | { step: "done"; user: AuthUser }
  | { step: "code"; method: "mail" | "totp"; challenge: string; ttlMinutes: number; rememberDays: number };

export interface SecurityState {
  method: "mail" | "totp";
  recoveryLeft: number;
  devices: number;
}
