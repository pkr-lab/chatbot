import path from "node:path";

const read = (key: string): string | undefined => {
  const value = process.env[key];
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
};

const readInt = (key: string, fallback: number): number => {
  const raw = read(key);
  if (raw === undefined) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const readFloat = (key: string, fallback: number): number => {
  const raw = read(key);
  if (raw === undefined) return fallback;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const readBool = (key: string, fallback: boolean): boolean => {
  const raw = read(key)?.toLowerCase();
  if (raw === undefined) return fallback;
  return ["1", "true", "yes", "ja", "on"].includes(raw);
};

const efforts = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof efforts)[number];

const readEffort = (): Effort => {
  const raw = read("AI_EFFORT")?.toLowerCase();
  return (efforts as readonly string[]).includes(raw ?? "") ? (raw as Effort) : "medium";
};

const readTimezone = (): string => {
  const candidate = read("TZ") ?? "Europe/Berlin";
  try {
    new Intl.DateTimeFormat("de-DE", { timeZone: candidate });
    return candidate;
  } catch {
    return "UTC";
  }
};

const readTrustProxy = (): number | false => {
  const raw = read("TRUST_PROXY")?.toLowerCase();
  if (raw === undefined || raw === "false" || raw === "0") return false;
  if (raw === "true") return 1;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : false;
};

export interface AccountConfig {
  name: string;
  apiKey?: string;
}

const readAccounts = (): AccountConfig[] => {
  const raw = [read("API_KEYS"), read("API_KEY")].filter(Boolean).join(",");
  const accounts: AccountConfig[] = [];
  for (const part of raw.split(/[,\n]/)) {
    const item = part.trim();
    if (!item) continue;
    const eq = item.indexOf("=");
    const hasLabel = eq > 0 && !item.startsWith("sk-");
    const apiKey = hasLabel ? item.slice(eq + 1).trim() : item;
    if (accounts.some((entry) => entry.apiKey === apiKey)) continue;
    accounts.push({ name: hasLabel ? item.slice(0, eq).trim() : `Konto ${accounts.length + 1}`, apiKey });
  }
  return accounts;
};

const requestedBackend = read("AI_BACKEND")?.toLowerCase();
const backend: "api" | "subscription" | "ollama" =
  requestedBackend === "api" || requestedBackend === "subscription" || requestedBackend === "ollama"
    ? requestedBackend
    : readAccounts().length > 0
      ? "api"
      : "subscription";

const ollamaNumCtx = readInt("OLLAMA_NUM_CTX", 16384);

const model = read("AI_MODEL") ?? "claude-opus-5-5";
const fallbackModels = ["claude-opus-5-5", "claude-opus-5", "claude-fable-5", "claude-sonnet-5-5"];
const fallbackSetting = read("ENABLE_FALLBACK")?.toLowerCase() ?? "auto";

export const config = {
  port: readInt("PORT", 3000),
  dataDir: path.resolve(read("DATA_DIR") ?? "./data"),
  publicDir: path.resolve(read("PUBLIC_DIR") ?? "./public"),
  backend,
  claudeToken: read("CLAUDE_CODE_OAUTH_TOKEN"),
  accounts: readAccounts(),
  apiBaseUrl: read("API_BASE_URL"),
  hasCredentials: backend === "subscription" || backend === "ollama" || readAccounts().length > 0,
  ollama: {
    url: (read("OLLAMA_URL") ?? "http://127.0.0.1:11434").replace(/\/+$/, ""),
    model: read("OLLAMA_MODEL") ?? "gemma3:27b-it-q8_0",
    numCtx: ollamaNumCtx,
    keepAlive: read("OLLAMA_KEEP_ALIVE") ?? "30m",
    temperature: readFloat("OLLAMA_TEMPERATURE", 0.6),
    wakeUrl: read("OLLAMA_WAKE_URL"),
    wakeToken: read("OLLAMA_WAKE_TOKEN"),
    wakeTarget: read("OLLAMA_WAKE_TARGET") ?? "ollama-pc",
    wakeTimeoutMs: readInt("OLLAMA_WAKE_TIMEOUT_SECONDS", 180) * 1000,
    wakePollMs: readInt("OLLAMA_WAKE_POLL_MS", 2000),
    loadTimeoutMs: readInt("OLLAMA_LOAD_TIMEOUT_SECONDS", 900) * 1000,
    firstTokenTimeoutMs: readInt("OLLAMA_FIRST_TOKEN_TIMEOUT_SECONDS", 900) * 1000,
  },
  model,
  effort: readEffort(),
  maxTokens: readInt("MAX_TOKENS", 64000),
  titleModel: read("TITLE_MODEL") ?? "claude-haiku-5-5",
  enableFallback:
    fallbackSetting === "auto"
      ? fallbackModels.some((prefix) => model.startsWith(prefix))
      : ["1", "true", "yes", "on"].includes(fallbackSetting),
  maxContextChars: readInt(
    "MAX_CONTEXT_CHARS",
    backend === "ollama" ? Math.max(4000, Math.floor((ollamaNumCtx - 4096) * 2.8)) : 400000,
  ),
  showThinking: readBool("SHOW_THINKING", true),
  adminEmail: read("ADMIN_EMAIL")?.toLowerCase(),
  adminPassword: read("ADMIN_PASSWORD"),
  publicUrl: (read("PUBLIC_URL") ?? `http://localhost:${readInt("PORT", 3000)}`).replace(/\/+$/, ""),
  resetTtlMinutes: readFloat("RESET_TTL_MINUTES", 30),
  inviteTtlHours: readFloat("INVITE_TTL_HOURS", 24),
  passwordMinLength: readInt("PASSWORD_MIN_LENGTH", 10),
  maxLoginFailures: readInt("MAX_LOGIN_FAILURES", 3),
  maxAccountFailures: readInt("MAX_ACCOUNT_FAILURES", 20),
  lockHours: readFloat("LOCK_HOURS", 24),
  sessionSecret: read("SESSION_SECRET"),
  sessionIdleHours: readFloat("SESSION_IDLE_HOURS", 3),
  sessionMaxHours: readFloat("SESSION_MAX_HOURS", 24),
  codeTtlMinutes: readFloat("CODE_TTL_MINUTES", 10),
  codeResendSeconds: readFloat("CODE_RESEND_SECONDS", 30),
  codeRequestsPerHour: readInt("CODE_REQUESTS_PER_HOUR", 5),
  mail: {
    transport: read("MAIL_TRANSPORT")?.toLowerCase(),
    from: read("MAIL_FROM") ?? "Plaudi <no-reply@localhost>",
    webhookUrl: read("MAIL_WEBHOOK_URL"),
    webhookToken: read("MAIL_WEBHOOK_TOKEN"),
    smtpHost: read("SMTP_HOST"),
    smtpPort: readInt("SMTP_PORT", 587),
    smtpUser: read("SMTP_USER"),
    smtpPass: read("SMTP_PASS"),
    smtpSecure: readBool("SMTP_SECURE", false),
  },
  secureCookies: readBool("COOKIE_SECURE", false),
  trustProxy: readTrustProxy(),
  timezone: readTimezone(),
  systemPrompt: read("SYSTEM_PROMPT"),
  maxMessageChars: readInt("MAX_MESSAGE_CHARS", 100000),
} as const;
