import { config } from "./config.js";
import { OllamaError } from "./ollama.js";

const fallbackTitle = (text: string): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return "Neuer Chat";
  return flat.length <= 48 ? flat : `${flat.slice(0, 47).trimEnd()}…`;
};

export const initialTitle = fallbackTitle;

export const describeError = (error: unknown): { status: number; message: string } => {
  if (error instanceof OllamaError) {
    return { status: error.kind === "not_waking" ? 503 : 502, message: error.message };
  }
  return { status: 500, message: "Unerwarteter Serverfehler." };
};

export const contextWindow = (): number => config.ollama.numCtx;
