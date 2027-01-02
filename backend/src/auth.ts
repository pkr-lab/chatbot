import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { NextFunction, Request, Response, Router } from "express";
import express from "express";
import { config } from "./config.js";
import { serverSecret } from "./secret.js";
import {
  deviceFamily,
  enrolment,
  matchTotp,
  newRecoveryCodes,
  newTotpSecret,
  normalizeRecoveryCode,
  openSecret,
  recoveryHash,
  sealSecret,
} from "./second-factor.js";
import {
  adminCount,
  adoptOrphans,
  bumpCodeAttempts,
  countDevices,
  countRecoveryCodes,
  deleteDevice,
  deleteUserDevices,
  disableTotp,
  enableTotp,
  findDevice,
  findRotatedDevice,
  insertDevice,
  rotateDevice,
  setTotpPending,
  setTotpStep,
  useRecoveryCode,
  clearAttempts,
  clearAttemptsByPrefix,
  lockedUntilByPrefix,
  lockedUntil,
  recordFailure,
  resetPassword,
  createUser,
  deleteCode,
  deleteSession,
  deleteUserSessions,
  findSession,
  findUserByEmail,
  findUserById,
  getCode,
  insertSession,
  listUsers,
  markLogin,
  purgeExpired,
  putCode,
  findReset,
  deleteReset,
  deleteSessionsExcept,
  putReset,
  removeUser,
  setPasswordHash,
  touchSession,
  updateRole,
  userCount,
  type UserRow,
} from "./db.js";
import { loginCodeMail, resetMail, securityMail, sendMail, transportKind } from "./mailer.js";
import { DUMMY_HASH, hashPassword, validatePassword, verifyPassword } from "./password.js";

export interface AuthUser {
  id: number;
  email: string;
  role: "admin" | "user";
}

const COOKIE_NAME = config.secureCookies ? "__Host-plaudi_session" : "plaudi_session";
const DEVICE_COOKIE = config.secureCookies ? "__Host-plaudi_device" : "plaudi_device";
const DAY_MS = 24 * 60 * 60 * 1000;
const ENROLMENT_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_FACTOR_FAILURES = 10;
const RESEND_COOLDOWN_MS = config.codeResendSeconds * 1000;
const TOUCH_INTERVAL_MS = 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MAX_USERS = 200;
const EMAIL_PATTERN = /^[^\s@<>()[\],;:"\\]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?\.[A-Za-z]{2,}$/;

const secret = serverSecret;

const sha256 = (value: string): string => crypto.createHash("sha256").update(value).digest("hex");

const newToken = (): string => crypto.randomBytes(32).toString("base64url");

const LOCK_MS = config.lockHours * HOUR_MS;
const FAILURE_WINDOW_MS = config.lockHours * HOUR_MS;
const attemptKey = (email: string): string => `login:${email}`;
const factorKey = (userId: number): string => `totp:${userId}`;
const sourcePrefix = (email: string): string => `login-ip:${email}|`;

const loginLock = (email: string, ip: string): number => Math.max(lockedUntil(attemptKey(email)), lockedUntil(sourcePrefix(email) + ip));

const recordLoginFailure = (email: string, ip: string): { failures: number; lockedUntil: number } => {
  const source = recordFailure(sourcePrefix(email) + ip, config.maxLoginFailures, FAILURE_WINDOW_MS, LOCK_MS);
  const account = recordFailure(attemptKey(email), config.maxAccountFailures, FAILURE_WINDOW_MS, LOCK_MS);
  return { failures: source.failures, lockedUntil: Math.max(source.lockedUntil, account.lockedUntil) };
};

const clearAllLoginLocks = (email: string): void => {
  clearAttempts(attemptKey(email));
  clearAttemptsByPrefix(sourcePrefix(email));
};

const lockMessage = (until: number): string => {
  const when = new Intl.DateTimeFormat("de-DE", {
    timeZone: config.timezone,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(until);
  return `Zu viele Fehlversuche. Der Zugang ist bis ${when} Uhr gesperrt. Mit „Passwort vergessen“ kannst du die Sperre aufheben.`;
};

const factorLockMessage = (until: number): string => {
  const when = new Intl.DateTimeFormat("de-DE", { timeZone: config.timezone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(until);
  return `Zu viele falsche Codes. Die Anmeldung mit der App ist bis ${when} Uhr gesperrt. Ein Administrator kann sie entsperren.`;
};

const failureMessage = (base: string, failures: number): string => {
  const left = Math.max(0, config.maxLoginFailures - failures);
  return `${base} Noch ${left} ${left === 1 ? "Versuch" : "Versuche"}, danach ist der Zugang ${Math.round(config.lockHours)} Stunden gesperrt.`;
};

const issueResetMail = (userId: number, email: string, invite: boolean): string => {
  const token = newToken();
  const ttlMinutes = invite ? config.inviteTtlHours * 60 : config.resetTtlMinutes;
  putReset(userId, sha256(token), Date.now() + ttlMinutes * 60 * 1000);
  sendMail(resetMail(email, token, ttlMinutes, invite)).catch((error: unknown) => {
    console.error("[auth] Mail konnte nicht gesendet werden:", error instanceof Error ? error.message : error);
  });
  return `${config.publicUrl}/reset#token=${token}`;
};

const codeHash = (email: string, code: string): string =>
  crypto.createHmac("sha256", secret).update(`login-code:${email}:${code}`).digest("hex");

const safeEqual = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

const dummyHash = codeHash("nobody@invalid", "000000");

export const normalizeEmail = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) return null;
  return email;
};

class Limiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  allow(key: string): boolean {
    const now = Date.now();
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    entry.count += 1;
    return entry.count <= this.max;
  }

  sweep(): void {
    const now = Date.now();
    for (const [key, entry] of this.hits) if (entry.resetAt <= now) this.hits.delete(key);
  }
}

const loginByIp = new Limiter(30, 15 * 60 * 1000);
const codesPerEmail = new Limiter(config.codeRequestsPerHour, 60 * 60 * 1000);
const verifyByIp = new Limiter(30, 15 * 60 * 1000);
const forgotByIp = new Limiter(10, 15 * 60 * 1000);
const forgotByEmail = new Limiter(3, 60 * 60 * 1000);
const resetByIp = new Limiter(20, 15 * 60 * 1000);
const lastSent = new Map<string, number>();
const lastForgot = new Map<string, number>();

setInterval(() => {
  loginByIp.sweep();
  codesPerEmail.sweep();
  verifyByIp.sweep();
  forgotByIp.sweep();
  forgotByEmail.sweep();
  resetByIp.sweep();
  const now = Date.now();
  for (const [key, time] of lastSent) if (now - time > RESEND_COOLDOWN_MS) lastSent.delete(key);
  for (const [key, time] of lastForgot) if (now - time > RESEND_COOLDOWN_MS) lastForgot.delete(key);
  purgeExpired();
}, 5 * 60 * 1000).unref();

const cookieOptions = {
  httpOnly: true,
  sameSite: "strict" as const,
  secure: config.secureCookies,
  path: "/",
};

const sessionLifetime = (createdAt: number, now: number): number =>
  Math.min(now + config.sessionIdleHours * HOUR_MS, createdAt + config.sessionMaxHours * HOUR_MS);

const notify = (email: string, what: string): void => {
  sendMail(securityMail(email, what)).catch((error: unknown) => {
    console.error("[auth] Hinweis-Mail konnte nicht gesendet werden:", error instanceof Error ? error.message : error);
  });
};

const deviceExpiry = (createdAt: number, now: number): number =>
  Math.min(now + config.deviceTrustDays * DAY_MS, createdAt + config.deviceTrustMaxDays * DAY_MS);

const deviceToken = (req: Request): string | null => {
  const token = req.cookies?.[DEVICE_COOKIE];
  return typeof token === "string" && token.length >= 20 && token.length <= 100 ? token : null;
};

const setDeviceCookie = (res: Response, token: string, expiresAt: number): void => {
  res.cookie(DEVICE_COOKIE, token, { ...cookieOptions, maxAge: Math.max(0, expiresAt - Date.now()) });
};

const forgetDeviceCookie = (res: Response): void => {
  if (deviceToken(res.req)) res.clearCookie(DEVICE_COOKIE, cookieOptions);
};

const trustDevice = (req: Request, res: Response, user: UserRow): void => {
  const previous = deviceToken(req);
  if (previous) deleteDevice(sha256(previous));
  const token = newToken();
  const now = Date.now();
  const expiresAt = deviceExpiry(now, now);
  insertDevice(sha256(token), user.id, deviceFamily(req.get("user-agent")), expiresAt);
  setDeviceCookie(res, token, expiresAt);
  notify(user.email, "Ein neues Gerät wurde für dein Plaudi-Konto gemerkt. Dort reicht ab jetzt das Passwort ohne zweiten Faktor.");
};

const useTrustedDevice = (req: Request, res: Response, user: UserRow): boolean => {
  const token = deviceToken(req);
  if (!token) return false;
  const hash = sha256(token);
  const now = Date.now();
  const device = findDevice(hash);
  if (!device) {
    const rotated = findRotatedDevice(hash);
    if (rotated?.user_id === user.id) {
      deleteUserDevices(user.id);
      deleteUserSessions(user.id);
      forgetDeviceCookie(res);
      console.warn(`[auth] verbrauchtes Geräte-Token von ${req.ip ?? "unknown"}, alle Geräte von ${user.email} vergessen`);
      notify(user.email, "Ein bereits verbrauchtes Geräte-Merkmal wurde erneut benutzt. Vorsichtshalber wurden alle gemerkten Geräte vergessen und alle Sitzungen beendet.");
    }
    return false;
  }
  if (device.user_id !== user.id) return false;
  if (device.expires_at <= now || device.family !== deviceFamily(req.get("user-agent"))) {
    deleteDevice(hash);
    forgetDeviceCookie(res);
    return false;
  }
  const next = newToken();
  const expiresAt = deviceExpiry(device.created_at, now);
  rotateDevice(hash, sha256(next), expiresAt);
  setDeviceCookie(res, next, expiresAt);
  return true;
};

const startSession = (req: Request, res: Response, user: UserRow): void => {
  clearAttempts(attemptKey(user.email));
  clearAttempts(sourcePrefix(user.email) + (req.ip ?? "unknown"));
  deleteCode(user.email);
  markLogin(user.id);
  const token = newToken();
  const now = Date.now();
  insertSession(sha256(token), user.id, sessionLifetime(now, now), req.ip ?? null, req.get("user-agent") ?? null);
  res.cookie(COOKIE_NAME, token, { ...cookieOptions, maxAge: config.sessionMaxHours * HOUR_MS });
  console.log(`[auth] Anmeldung von ${user.email}`);
};

const checkAuthenticator = (user: UserRow, input: string): boolean => {
  if (!user.totp_secret) return false;
  const recovery = normalizeRecoveryCode(input);
  if (recovery) {
    if (!useRecoveryCode(user.id, recoveryHash(user.id, recovery))) return false;
    notify(user.email, `Ein Wiederherstellungscode wurde benutzt. Übrig: ${countRecoveryCodes(user.id)}.`);
    return true;
  }
  const secretText = openSecret(user.id, user.totp_secret);
  const step = secretText ? matchTotp(secretText, input, user.totp_last_step) : null;
  if (step === null) return false;
  setTotpStep(user.id, step);
  return true;
};

const authenticate = (req: Request, extend: boolean): { user: AuthUser; sessionId: string } | null => {
  const token = req.cookies?.[COOKIE_NAME];
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return null;
  const id = sha256(token);
  const session = findSession(id);
  if (!session) return null;
  const now = Date.now();
  if (session.expires_at <= now || session.created_at + config.sessionMaxHours * HOUR_MS <= now) {
    deleteSession(id);
    return null;
  }
  if (deviceFamily(session.user_agent) !== deviceFamily(req.get("user-agent"))) {
    deleteSession(id);
    console.warn(`[auth] Sitzung von ${session.email} mit anderem Gerätetyp von ${req.ip ?? "unknown"} beendet`);
    return null;
  }
  if (extend && now - session.last_seen > TOUCH_INTERVAL_MS) touchSession(id, sessionLifetime(session.created_at, now));
  return { user: { id: session.user_id, email: session.email, role: session.role }, sessionId: id };
};

export const requireAuth = (req: Request, res: Response, next: NextFunction): void => {
  const result = authenticate(req, !(req.method === "GET" && req.path === "/pc/status"));
  if (!result) {
    res.status(401).json({ error: "Nicht angemeldet." });
    return;
  }
  res.locals.user = result.user;
  res.locals.sessionId = result.sessionId;
  next();
};

export const requireAdmin = (_req: Request, res: Response, next: NextFunction): void => {
  if ((res.locals.user as AuthUser | undefined)?.role !== "admin") {
    res.status(403).json({ error: "Dafür sind Administratorrechte nötig." });
    return;
  }
  next();
};

export const currentUser = (res: Response): AuthUser => res.locals.user as AuthUser;

export const csrfGuard = (req: Request, res: Response, next: NextFunction): void => {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
    next();
    return;
  }
  const site = req.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    res.status(403).json({ error: "Anfrage von fremder Herkunft abgelehnt." });
    return;
  }
  const origin = req.get("origin");
  if (origin) {
    let host = "";
    try {
      host = new URL(origin).host;
    } catch {
      host = "";
    }
    if (host !== req.host) {
      res.status(403).json({ error: "Anfrage von fremder Herkunft abgelehnt." });
      return;
    }
  }
  next();
};

export const initUsers = async (): Promise<void> => {
  if (config.adminEmail) {
    const existing = findUserByEmail(config.adminEmail);
    const admin = existing ?? createUser(config.adminEmail, "admin");
    if (admin.role !== "admin") updateRole(admin.id, "admin");
    adoptOrphans(admin.id);
    if (config.adminPassword && !admin.password_hash) {
      const problem = validatePassword(config.adminPassword, admin.email);
      if (problem) throw new Error(`ADMIN_PASSWORD abgelehnt: ${problem}`);
      setPasswordHash(admin.id, await hashPassword(config.adminPassword));
      console.log("Passwort des Administrators wurde aus ADMIN_PASSWORD gesetzt. Entferne die Variable danach aus der .env.");
    }
  } else if (userCount() === 0) {
    throw new Error("Kein Benutzer vorhanden. Setze ADMIN_EMAIL auf die E-Mail-Adresse des ersten Administrators.");
  } else {
    const first = listUsers().find((user) => user.role === "admin");
    if (first) adoptOrphans(first.id);
  }
  console.log(`Mail-Versand: ${transportKind()}`);
  if (transportKind() === "console") {
    console.warn("WARNUNG: Mail-Versand 'console' schreibt Codes und Links ins Log. Nur zum Testen verwenden.");
  }
  if (process.env.NODE_ENV === "production" && !config.secureCookies) {
    console.warn("WARNUNG: COOKIE_SECURE ist aus. Für Betrieb über das Internet HTTPS verwenden und COOKIE_SECURE=true setzen.");
  }
  if (!process.env.PUBLIC_URL) {
    console.warn(`WARNUNG: PUBLIC_URL ist nicht gesetzt. Links in Mails zeigen auf ${config.publicUrl}.`);
  }
};

const queues = new Map<string, Promise<unknown>>();

const oneAtATime =
  (keyOf: (req: Request, res: Response) => string, handler: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response): Promise<void> => {
    const key = keyOf(req, res);
    const result = (queues.get(key) ?? Promise.resolve()).then(() => handler(req, res));
    const tail = result
      .catch(() => {})
      .then(() => {
        if (queues.get(key) === tail) queues.delete(key);
      });
    queues.set(key, tail);
    return result;
  };

const publicUser = (user: AuthUser) => ({ id: user.id, email: user.email, role: user.role });

const GENERIC_LOGIN_ERROR = "E-Mail oder Passwort falsch.";
const GENERIC_CODE_ERROR = "Code ungültig oder abgelaufen.";

export const authRouter = (): Router => {
  const router = express.Router();

  router.get("/me", (req, res) => {
    const result = authenticate(req, true);
    res.json(result ? { authenticated: true, user: publicUser(result.user) } : { authenticated: false });
  });

  router.post("/login", oneAtATime((req) => attemptKey(normalizeEmail(req.body?.email) ?? ""), async (req, res) => {
    const ip = req.ip ?? "unknown";
    if (!loginByIp.allow(ip)) {
      res.status(429).json({ error: "Zu viele Anfragen. Bitte später erneut versuchen." });
      return;
    }
    const email = normalizeEmail(req.body?.email);
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!email || !password) {
      res.status(400).json({ error: "Bitte E-Mail-Adresse und Passwort angeben." });
      return;
    }
    const locked = loginLock(email, ip);
    if (locked) {
      res.status(423).json({ error: lockMessage(locked), lockedUntil: locked });
      return;
    }
    const user = findUserByEmail(email);
    const valid = password.length <= 128 && (await verifyPassword(password, user?.password_hash ?? DUMMY_HASH));
    if (!user || !user.password_hash || !valid) {
      const result = recordLoginFailure(email, ip);
      console.warn(`[auth] fehlgeschlagene Passwort-Prüfung von ${ip}`);
      if (result.lockedUntil) {
        res.status(423).json({ error: lockMessage(result.lockedUntil), lockedUntil: result.lockedUntil });
        return;
      }
      res.status(401).json({ error: failureMessage(GENERIC_LOGIN_ERROR, result.failures) });
      return;
    }
    const now = Date.now();
    if (useTrustedDevice(req, res, user)) {
      startSession(req, res, user);
      res.json({ step: "done", user: publicUser(user) });
      return;
    }
    const challenge = newToken();
    const expiresAt = now + config.codeTtlMinutes * 60 * 1000;
    const answer = { step: "code", challenge, ttlMinutes: config.codeTtlMinutes, rememberDays: Math.round(config.deviceTrustDays) };
    if (user.totp_secret) {
      putCode(email, newToken(), sha256(challenge), expiresAt);
      res.json({ ...answer, method: "totp" });
      return;
    }
    const last = lastSent.get(email);
    if ((last && now - last < RESEND_COOLDOWN_MS) || !codesPerEmail.allow(email)) {
      res.status(429).json({ error: "Zu viele Codes angefordert. Bitte kurz warten." });
      return;
    }
    lastSent.set(email, now);
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
    putCode(email, codeHash(email, code), sha256(challenge), expiresAt);
    sendMail(loginCodeMail(email, code, config.codeTtlMinutes)).catch((error: unknown) => {
      console.error("[auth] Code-Mail konnte nicht gesendet werden:", error instanceof Error ? error.message : error);
    });
    res.json({ ...answer, method: "mail" });
  }));

  router.post("/verify", (req, res) => {
    const ip = req.ip ?? "unknown";
    if (!verifyByIp.allow(ip)) {
      res.status(429).json({ error: "Zu viele Versuche. Bitte später erneut versuchen." });
      return;
    }
    const email = normalizeEmail(req.body?.email);
    const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
    const challenge = typeof req.body?.challenge === "string" ? req.body.challenge : "";
    const invalid = (): void => {
      res.status(401).json({ error: GENERIC_CODE_ERROR });
    };
    if (!email || !(/^\d{6}$/.test(code) || normalizeRecoveryCode(code)) || challenge.length < 20 || challenge.length > 100) {
      invalid();
      return;
    }
    const locked = loginLock(email, ip);
    if (locked) {
      res.status(423).json({ error: lockMessage(locked), lockedUntil: locked });
      return;
    }
    const row = getCode(email);
    const user = findUserByEmail(email);
    const factorLocked = user?.totp_secret && row && safeEqual(sha256(challenge), row.challenge_hash) ? lockedUntil(factorKey(user.id)) : 0;
    if (factorLocked) {
      res.status(423).json({ error: factorLockMessage(factorLocked), lockedUntil: factorLocked });
      return;
    }
    const usable = Boolean(row && user && row.expires_at > Date.now() && row.attempts < MAX_ATTEMPTS);
    const codeMatches = safeEqual(codeHash(email, code), row?.code_hash ?? dummyHash);
    const challengeMatches = safeEqual(sha256(challenge), row?.challenge_hash ?? sha256("none"));
    if (row && challengeMatches) bumpCodeAttempts(email);
    const accepted = usable && challengeMatches && user ? (user.totp_secret ? checkAuthenticator(user, code) : codeMatches) : false;
    if (!accepted || !user) {
      console.warn(`[auth] fehlgeschlagene Code-Prüfung von ${ip}`);
      if (row && challengeMatches) {
        if (user?.totp_secret) {
          const factor = recordFailure(factorKey(user.id), MAX_FACTOR_FAILURES, FAILURE_WINDOW_MS, LOCK_MS);
          if (factor.lockedUntil) notify(user.email, "Nach vielen falschen Codes ist die Anmeldung mit der Authenticator-App vorübergehend gesperrt. Jemand kennt dein Passwort.");
        }
        const result = recordLoginFailure(email, ip);
        if (result.lockedUntil) {
          deleteCode(email);
          res.status(423).json({ error: lockMessage(result.lockedUntil), lockedUntil: result.lockedUntil });
          return;
        }
        res.status(401).json({ error: failureMessage(GENERIC_CODE_ERROR, result.failures) });
        return;
      }
      invalid();
      return;
    }
    clearAttempts(factorKey(user.id));
    startSession(req, res, user);
    if (req.body?.remember === true) trustDevice(req, res, user);
    res.json({ ok: true, user: publicUser(user) });
  });

  router.post("/forgot", (req, res) => {
    const ip = req.ip ?? "unknown";
    if (!forgotByIp.allow(ip)) {
      res.status(429).json({ error: "Zu viele Anfragen. Bitte später erneut versuchen." });
      return;
    }
    const email = normalizeEmail(req.body?.email);
    if (!email) {
      res.status(400).json({ error: "Bitte eine gültige E-Mail-Adresse angeben." });
      return;
    }
    const now = Date.now();
    const last = lastForgot.get(email);
    if ((last && now - last < RESEND_COOLDOWN_MS) || !forgotByEmail.allow(email)) {
      res.status(429).json({ error: "Zu viele Anfragen für diese Adresse. Bitte später erneut versuchen." });
      return;
    }
    lastForgot.set(email, now);
    res.status(202).json({ ok: true });
    setImmediate(() => {
      const user = findUserByEmail(email);
      if (user) issueResetMail(user.id, user.email, false);
    });
  });

  router.post("/reset", async (req, res) => {
    const ip = req.ip ?? "unknown";
    if (!resetByIp.allow(ip)) {
      res.status(429).json({ error: "Zu viele Versuche. Bitte später erneut versuchen." });
      return;
    }
    const token = typeof req.body?.token === "string" ? req.body.token : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const reset = token.length >= 20 && token.length <= 100 ? findReset(sha256(token)) : undefined;
    const user = reset && reset.expires_at > Date.now() ? findUserById(reset.user_id) : undefined;
    if (!reset || !user) {
      res.status(400).json({ error: "Der Link ist ungültig oder abgelaufen." });
      return;
    }
    const problem = validatePassword(password, user.email);
    if (problem) {
      res.status(400).json({ error: problem });
      return;
    }
    deleteReset(user.id);
    setPasswordHash(user.id, await hashPassword(password));
    deleteCode(user.email);
    deleteUserSessions(user.id);
    deleteUserDevices(user.id);
    clearAllLoginLocks(user.email);
    console.log(`[auth] Passwort von ${user.email} wurde gesetzt`);
    res.json({ ok: true });
  });

  const account = (handler: (req: Request, res: Response, user: UserRow) => Promise<void>) =>
    oneAtATime((_req, res) => `change:${currentUser(res).id}`, async (req, res) => {
      const blockedUntil = lockedUntil(`change:${currentUser(res).id}`);
      if (blockedUntil) {
        res.status(423).json({ error: lockMessage(blockedUntil), lockedUntil: blockedUntil });
        return;
      }
      const user = findUserById(currentUser(res).id);
      if (!user) {
        res.status(401).json({ error: "Nicht angemeldet." });
        return;
      }
      await handler(req, res, user);
    });

  const reject = (res: Response, user: UserRow, message: string): void => {
    const result = recordFailure(`change:${user.id}`, config.maxLoginFailures, FAILURE_WINDOW_MS, LOCK_MS);
    if (result.lockedUntil) {
      res.status(423).json({ error: lockMessage(result.lockedUntil), lockedUntil: result.lockedUntil });
      return;
    }
    res.status(403).json({ error: failureMessage(message, result.failures) });
  };

  const passwordMatches = async (user: UserRow, input: unknown): Promise<boolean> => {
    const password = typeof input === "string" ? input : "";
    const valid = password.length <= 128 && (await verifyPassword(password, user.password_hash ?? DUMMY_HASH));
    return Boolean(user.password_hash) && valid;
  };

  const secondFactorChanged = (res: Response, user: UserRow, what: string): void => {
    deleteSessionsExcept(user.id, res.locals.sessionId as string);
    deleteUserDevices(user.id);
    deleteCode(user.email);
    clearAttempts(`change:${user.id}`);
    forgetDeviceCookie(res);
    notify(user.email, what);
    console.log(`[auth] ${user.email}: ${what}`);
  };

  router.get("/security", requireAuth, (_req, res) => {
    const user = findUserById(currentUser(res).id);
    res.json({
      method: user?.totp_secret ? "totp" : "mail",
      recoveryLeft: countRecoveryCodes(currentUser(res).id),
      devices: countDevices(currentUser(res).id),
    });
  });

  router.post("/devices/forget", requireAuth, (_req, res) => {
    deleteUserDevices(currentUser(res).id);
    forgetDeviceCookie(res);
    res.json({ ok: true });
  });

  router.post("/totp/setup", requireAuth, account(async (req, res, user) => {
    if (!(await passwordMatches(user, req.body?.password))) {
      reject(res, user, "Das Passwort ist falsch.");
      return;
    }
    if (user.totp_secret) {
      res.status(409).json({ error: "Die Authenticator-App ist bereits eingerichtet." });
      return;
    }
    const secretText = newTotpSecret();
    setTotpPending(user.id, sealSecret(user.id, secretText), Date.now() + ENROLMENT_MS);
    res.json({ secret: secretText, ...enrolment(user.email, secretText) });
  }));

  router.post("/totp/enable", requireAuth, account(async (req, res, user) => {
    const pending = user.totp_pending && (user.totp_pending_expires ?? 0) > Date.now() ? openSecret(user.id, user.totp_pending) : null;
    if (!pending || user.totp_secret) {
      res.status(400).json({ error: "Die Einrichtung ist abgelaufen. Bitte neu beginnen." });
      return;
    }
    const step = matchTotp(pending, typeof req.body?.code === "string" ? req.body.code.trim() : "", 0);
    if (step === null) {
      reject(res, user, "Der Code passt nicht. Stimmt die Uhrzeit auf dem Telefon?");
      return;
    }
    const recoveryCodes = newRecoveryCodes();
    enableTotp(user.id, step, recoveryCodes.map((code) => recoveryHash(user.id, normalizeRecoveryCode(code) as string)));
    secondFactorChanged(res, user, "Der zweite Faktor wurde auf eine Authenticator-App umgestellt.");
    res.json({ recoveryCodes });
  }));

  router.post("/totp/disable", requireAuth, account(async (req, res, user) => {
    if (!(await passwordMatches(user, req.body?.password))) {
      reject(res, user, "Das Passwort ist falsch.");
      return;
    }
    if (!checkAuthenticator(user, typeof req.body?.code === "string" ? req.body.code.trim() : "")) {
      reject(res, user, "Der Code aus der App passt nicht.");
      return;
    }
    disableTotp(user.id);
    secondFactorChanged(res, user, "Der zweite Faktor wurde wieder auf E-Mail-Codes umgestellt.");
    res.json({ ok: true });
  }));

  router.post("/password", requireAuth, account(async (req, res, user) => {
    const next = typeof req.body?.next === "string" ? req.body.next : "";
    if (!(await passwordMatches(user, req.body?.current))) {
      reject(res, user, "Das aktuelle Passwort ist falsch.");
      return;
    }
    const problem = validatePassword(next, user.email);
    if (problem) {
      res.status(400).json({ error: problem });
      return;
    }
    clearAttempts(`change:${user.id}`);
    setPasswordHash(user.id, await hashPassword(next));
    deleteSessionsExcept(user.id, res.locals.sessionId as string);
    deleteUserDevices(user.id);
    forgetDeviceCookie(res);
    console.log(`[auth] ${user.email} hat das Passwort geändert`);
    res.json({ ok: true });
  }));

  router.post("/logout", (req, res) => {
    const result = authenticate(req, true);
    if (result) deleteSession(result.sessionId);
    res.clearCookie(COOKIE_NAME, cookieOptions);
    res.json({ ok: true });
  });

  router.post("/logout-all", requireAuth, (_req, res) => {
    deleteUserSessions(currentUser(res).id);
    deleteUserDevices(currentUser(res).id);
    forgetDeviceCookie(res);
    res.clearCookie(COOKIE_NAME, cookieOptions);
    res.json({ ok: true });
  });

  return router;
};

export const adminRouter = (): Router => {
  const router = express.Router();

  const view = (user: UserRow) => ({
    second_factor: user.totp_secret ? "totp" : "mail",
    locked_until: Math.max(lockedUntil(attemptKey(user.email)), lockedUntil(factorKey(user.id)), lockedUntilByPrefix(sourcePrefix(user.email))) || null,
    id: user.id,
    email: user.email,
    role: user.role,
    created_at: user.created_at,
    last_login: user.last_login,
    has_password: Boolean(user.password_hash),
  });

  router.get("/users", (_req, res) => {
    res.json(listUsers().map(view));
  });

  router.post("/users", (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const role = req.body?.role === "admin" ? "admin" : "user";
    if (!email) {
      res.status(400).json({ error: "Bitte eine gültige E-Mail-Adresse angeben." });
      return;
    }
    if (findUserByEmail(email)) {
      res.status(409).json({ error: "Diese Adresse hat bereits Zugriff." });
      return;
    }
    if (userCount() >= MAX_USERS) {
      res.status(400).json({ error: `Es sind höchstens ${MAX_USERS} Benutzer möglich.` });
      return;
    }
    const created = createUser(email, role);
    issueResetMail(created.id, created.email, true);
    console.log(`[admin] ${currentUser(res).email} hat ${email} (${role}) angelegt`);
    res.status(201).json(view(created));
  });

  router.post("/users/:id/reset-password", (req, res) => {
    const target = findUserById(Number(req.params.id));
    if (!target) {
      res.status(404).json({ error: "Benutzer nicht gefunden." });
      return;
    }
    resetPassword(target.id);
    deleteUserSessions(target.id);
    deleteUserDevices(target.id);
    deleteCode(target.email);
    clearAllLoginLocks(target.email);
    clearAttempts(`change:${target.id}`);
    const link = issueResetMail(target.id, target.email, true);
    console.log(`[admin] ${currentUser(res).email} hat das Passwort von ${target.email} zurückgesetzt`);
    res.json({ ok: true, link });
  });

  router.post("/users/:id/reset-second-factor", (req, res) => {
    const target = findUserById(Number(req.params.id));
    if (!target) {
      res.status(404).json({ error: "Benutzer nicht gefunden." });
      return;
    }
    if (target.id === currentUser(res).id) {
      res.status(400).json({ error: "Deinen eigenen zweiten Faktor änderst du unter Konto." });
      return;
    }
    disableTotp(target.id);
    clearAttempts(factorKey(target.id));
    deleteUserSessions(target.id);
    deleteUserDevices(target.id);
    deleteCode(target.email);
    clearAttempts(`change:${target.id}`);
    notify(target.email, "Ein Administrator hat deinen zweiten Faktor auf E-Mail-Codes zurückgesetzt.");
    console.log(`[admin] ${currentUser(res).email} hat den zweiten Faktor von ${target.email} zurückgesetzt`);
    res.json({ ok: true });
  });

  router.post("/users/:id/unlock", (req, res) => {
    const target = findUserById(Number(req.params.id));
    if (!target) {
      res.status(404).json({ error: "Benutzer nicht gefunden." });
      return;
    }
    clearAllLoginLocks(target.email);
    clearAttempts(factorKey(target.id));
    clearAttempts(`change:${target.id}`);
    console.log(`[admin] ${currentUser(res).email} hat die Sperre von ${target.email} aufgehoben`);
    res.json({ ok: true });
  });

  router.post("/users/:id/invite", (req, res) => {
    const target = findUserById(Number(req.params.id));
    if (!target) {
      res.status(404).json({ error: "Benutzer nicht gefunden." });
      return;
    }
    issueResetMail(target.id, target.email, true);
    console.log(`[admin] ${currentUser(res).email} hat ${target.email} eingeladen`);
    res.json({ ok: true });
  });

  router.patch("/users/:id", (req, res) => {
    const target = findUserById(Number(req.params.id));
    const role = req.body?.role;
    if (!target) {
      res.status(404).json({ error: "Benutzer nicht gefunden." });
      return;
    }
    if (role !== "admin" && role !== "user") {
      res.status(400).json({ error: "Ungültige Rolle." });
      return;
    }
    if (target.role === "admin" && role === "user" && adminCount() <= 1) {
      res.status(400).json({ error: "Es muss mindestens ein Administrator bleiben." });
      return;
    }
    updateRole(target.id, role);
    console.log(`[admin] ${currentUser(res).email} setzt ${target.email} auf ${role}`);
    res.json(view({ ...target, role }));
  });

  router.delete("/users/:id", (req, res) => {
    const target = findUserById(Number(req.params.id));
    const me = currentUser(res);
    if (!target) {
      res.status(404).json({ error: "Benutzer nicht gefunden." });
      return;
    }
    if (target.id === me.id) {
      res.status(400).json({ error: "Du kannst dich nicht selbst entfernen." });
      return;
    }
    if (target.role === "admin" && adminCount() <= 1) {
      res.status(400).json({ error: "Es muss mindestens ein Administrator bleiben." });
      return;
    }
    deleteUserSessions(target.id);
    deleteCode(target.email);
    removeUser(target.id);
    console.log(`[admin] ${me.email} hat ${target.email} entfernt`);
    res.status(204).end();
  });

  return router;
};
