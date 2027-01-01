import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

const loadSecret = (): string => {
  if (config.sessionSecret && config.sessionSecret.length >= 32) return config.sessionSecret;
  const file = path.join(config.dataDir, "session.secret");
  const existing = fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim() : "";
  if (existing.length >= 32) return existing;
  const created = crypto.randomBytes(48).toString("hex");
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.writeFileSync(file, created, { mode: 0o600 });
  return created;
};

export const serverSecret = loadSecret();
