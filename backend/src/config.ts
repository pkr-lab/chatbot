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

const ollamaNumCtx = readInt("OLLAMA_NUM_CTX", 16384);

export const config = {
  port: readInt("PORT", 3000),
  dataDir: path.resolve(read("DATA_DIR") ?? "./data"),
  publicDir: path.resolve(read("PUBLIC_DIR") ?? "./public"),
  ollama: {
    url: (read("OLLAMA_URL") ?? "http://127.0.0.1:11434").replace(/\/+$/, ""),
    model: read("OLLAMA_MODEL") ?? "gemma3:27b-it-q8_0",
    numCtx: ollamaNumCtx,
    keepAlive: read("OLLAMA_KEEP_ALIVE") ?? "4m",
    temperature: readFloat("OLLAMA_TEMPERATURE", 0.6),
    knowledgeTemperature: readFloat("OLLAMA_KNOWLEDGE_TEMPERATURE", 0.2),
    wakeUrl: read("OLLAMA_WAKE_URL"),
    wakeToken: read("OLLAMA_WAKE_TOKEN"),
    wakeTarget: read("OLLAMA_WAKE_TARGET") ?? "ollama-pc",
    wakeTimeoutMs: readInt("OLLAMA_WAKE_TIMEOUT_SECONDS", 180) * 1000,
    wakePollMs: readInt("OLLAMA_WAKE_POLL_MS", 2000),
    loadTimeoutMs: readInt("OLLAMA_LOAD_TIMEOUT_SECONDS", 900) * 1000,
    firstTokenTimeoutMs: readInt("OLLAMA_FIRST_TOKEN_TIMEOUT_SECONDS", 900) * 1000,
  },
  knowledgeDir: read("KNOWLEDGE_DIR"),
  knowledgeMaxChars: readInt("KNOWLEDGE_MAX_CHARS", 14000),
  maxContextChars: readInt("MAX_CONTEXT_CHARS", Math.max(4000, Math.floor((ollamaNumCtx - 4096) * 2.8))),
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
  sessionIdleHours: readFloat("SESSION_IDLE_HOURS", 168),
  sessionMaxHours: readFloat("SESSION_MAX_HOURS", 720),
  deviceTrustDays: readFloat("DEVICE_TRUST_DAYS", 30),
  deviceTrustMaxDays: readFloat("DEVICE_TRUST_MAX_DAYS", 180),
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
