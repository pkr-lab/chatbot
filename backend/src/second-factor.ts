import crypto from "node:crypto";
import qrcode from "qrcode-generator";
import { serverSecret } from "./secret.js";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_MS = 30_000;
const RECOVERY_CODES = 8;

const key = Buffer.from(crypto.hkdfSync("sha256", serverSecret, "plaudi", "totp-secret", 32));

export const base32Encode = (data: Buffer): string => {
  let bits = "";
  for (const byte of data) bits += byte.toString(2).padStart(8, "0");
  return (bits.match(/.{1,5}/g) ?? []).map((chunk) => ALPHABET[Number.parseInt(chunk.padEnd(5, "0"), 2)]).join("");
};

const base32Decode = (text: string): Buffer => {
  const bits = [...text].map((char) => ALPHABET.indexOf(char).toString(2).padStart(5, "0")).join("");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((chunk) => Number.parseInt(chunk, 2)));
};

export const totpAt = (secret: string, step: number): string => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = crypto.createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = (digest[digest.length - 1] as number) & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
};

export const matchTotp = (secret: string, code: string, lastStep: number, now = Date.now()): number | null => {
  if (!/^\d{6}$/.test(code)) return null;
  const current = Math.floor(now / STEP_MS);
  let matched: number | null = null;
  for (const step of [current - 1, current, current + 1]) {
    if (step > lastStep && crypto.timingSafeEqual(Buffer.from(totpAt(secret, step)), Buffer.from(code))) matched = step;
  }
  return matched;
};

export const newTotpSecret = (): string => base32Encode(crypto.randomBytes(20));

export const sealSecret = (userId: number, secret: string): string => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(String(userId)));
  const data = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString("base64url")).join(".");
};

export const openSecret = (userId: number, sealed: string): string | null => {
  try {
    const [iv, tag, data] = sealed.split(".").map((part) => Buffer.from(part, "base64url")) as [Buffer, Buffer, Buffer];
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
    decipher.setAAD(Buffer.from(String(userId)));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
};

export const enrolment = (email: string, secret: string): { uri: string; qr: string } => {
  const label = `Plaudi:${encodeURIComponent(email)}`;
  const uri = `otpauth://totp/${label}?secret=${secret}&issuer=Plaudi&algorithm=SHA1&digits=6&period=30`;
  const code = qrcode(0, "M");
  code.addData(uri);
  code.make();
  return { uri, qr: code.createDataURL(5, 20) };
};

export const normalizeRecoveryCode = (input: string): string | null => {
  const plain = input.toUpperCase().replace(/[\s-]/g, "");
  return /^[A-Z2-7]{12}$/.test(plain) ? plain : null;
};

export const recoveryHash = (userId: number, code: string): string =>
  crypto.createHmac("sha256", serverSecret).update(`recovery:${userId}:${code}`).digest("hex");

export const newRecoveryCodes = (): string[] =>
  Array.from({ length: RECOVERY_CODES }, () => {
    const plain = base32Encode(crypto.randomBytes(8)).slice(0, 12);
    return `${plain.slice(0, 4)}-${plain.slice(4, 8)}-${plain.slice(8)}`;
  });

const systems: [RegExp, string][] = [[/iPhone/, "iphone"], [/iPad/, "ipad"], [/Android/, "android"], [/Windows/, "windows"], [/Macintosh|Mac OS X/, "mac"], [/CrOS/, "chromeos"], [/Linux/, "linux"]];
const browsers: [RegExp, string][] = [[/Edg(e|A|iOS)?\//, "edge"], [/OPR\//, "opera"], [/SamsungBrowser/, "samsung"], [/Firefox|FxiOS/, "firefox"], [/Chrome|CriOS/, "chrome"], [/Safari/, "safari"]];

export const deviceFamily = (userAgent: string | null | undefined): string => {
  const agent = (userAgent ?? "").slice(0, 200);
  const find = (table: [RegExp, string][]): string => table.find(([pattern]) => pattern.test(agent))?.[1] ?? "other";
  return `${find(systems)}/${find(browsers)}`;
};
