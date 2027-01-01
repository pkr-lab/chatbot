import http from "node:http";
import https from "node:https";
import { config } from "./config.js";
import type { HistoryMessage, SystemBlock } from "./prompt.js";

export interface StreamInput {
  system: SystemBlock[];
  messages: HistoryMessage[];
  temperature?: number;
  signal: AbortSignal;
  onText: (delta: string) => void;
  onThinking: (delta: string) => void;
}

export interface StreamResult {
  text: string;
  thinking: string;
  stopReason: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export type OllamaErrorKind = "unreachable" | "wake_failed" | "not_waking" | "model_missing" | "timeout" | "failed";

export class OllamaError extends Error {
  constructor(
    public readonly kind: OllamaErrorKind,
    message: string,
  ) {
    super(message);
  }
}

export class OllamaAbortedError extends Error {
  constructor(public readonly partial: { text: string; thinking: string } = { text: "", thinking: "" }) {
    super("aborted");
  }
}

const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new OllamaAbortedError());
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new OllamaAbortedError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });

interface RequestOptions {
  method: "GET" | "POST";
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
  signal: AbortSignal;
  timeoutMs: number;
  onData?: (chunk: Buffer) => void;
}

const request = (options: RequestOptions): Promise<{ status: number; body: string }> =>
  new Promise((resolve, reject) => {
    const target = new URL(options.url);
    const transport = target.protocol === "https:" ? https : http;
    const payload = options.body === undefined ? null : Buffer.from(JSON.stringify(options.body));
    let settled = false;
    const finish = (action: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal.removeEventListener("abort", onAbort);
      action();
    };
    const req = transport.request(
      target,
      {
        method: options.method,
        headers: {
          ...(payload ? { "Content-Type": "application/json", "Content-Length": String(payload.length) } : {}),
          ...options.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => {
          if (options.onData && (res.statusCode ?? 0) < 400) options.onData(chunk);
          else chunks.push(chunk);
        });
        res.on("end", () => finish(() => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") })));
        res.on("error", (error) => finish(() => reject(error)));
      },
    );
    const timer = setTimeout(() => {
      req.destroy();
      finish(() => reject(new OllamaError("timeout", "Zeitüberschreitung bei der Anfrage an Ollama.")));
    }, options.timeoutMs);
    const onAbort = (): void => {
      req.destroy();
      finish(() => reject(new OllamaAbortedError()));
    };
    if (options.signal.aborted) return onAbort();
    options.signal.addEventListener("abort", onAbort, { once: true });
    req.on("error", (error) => finish(() => reject(error)));
    if (payload) req.write(payload);
    req.end();
  });

const probe = async (signal: AbortSignal): Promise<boolean> => {
  try {
    const res = await request({ method: "GET", url: `${config.ollama.url}/api/tags`, signal, timeoutMs: 3000 });
    return res.status === 200;
  } catch (error) {
    if (error instanceof OllamaAbortedError) throw error;
    return false;
  }
};

let waking: Promise<void> | null = null;

const wake = async (signal: AbortSignal, status: (text: string) => void): Promise<void> => {
  if (!config.ollama.wakeUrl || !config.ollama.wakeToken) {
    throw new OllamaError("unreachable", "Der Ollama-Rechner ist nicht erreichbar und es ist kein Wecken eingerichtet.");
  }
  status("Der Rechner wird geweckt …\n");
  let res;
  try {
    res = await request({
      method: "POST",
      url: config.ollama.wakeUrl,
      headers: { Authorization: `Bearer ${config.ollama.wakeToken}` },
      body: { target: config.ollama.wakeTarget },
      signal,
      timeoutMs: 15000,
    });
  } catch (error) {
    if (error instanceof OllamaAbortedError) throw error;
    throw new OllamaError("wake_failed", "Das Wecken des Rechners ist fehlgeschlagen (Wake-Dienst nicht erreichbar).");
  }
  if (res.status !== 200) {
    throw new OllamaError("wake_failed", `Das Wecken des Rechners ist fehlgeschlagen (Status ${res.status}).`);
  }
  const deadline = Date.now() + config.ollama.wakeTimeoutMs;
  let delay = config.ollama.wakePollMs;
  while (Date.now() < deadline) {
    await sleep(delay, signal);
    if (await probe(signal)) return;
    delay = Math.min(Math.round(delay * 1.5), 15000);
  }
  throw new OllamaError("not_waking", "Der Rechner ist nach dem Wecken nicht rechtzeitig bereit. Bitte gleich noch einmal versuchen.");
};

const untilAborted = (work: Promise<void>, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const onAbort = (): void => reject(new OllamaAbortedError());
    if (signal.aborted) return onAbort();
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });

const ensureAwake = async (signal: AbortSignal, status: (text: string) => void): Promise<void> => {
  if (await probe(signal)) return;
  if (!waking) {
    waking = wake(new AbortController().signal, status).finally(() => {
      waking = null;
    });
  }
  await untilAborted(waking, signal);
};

const modelLoaded = async (signal: AbortSignal): Promise<boolean> => {
  try {
    const res = await request({ method: "GET", url: `${config.ollama.url}/api/ps`, signal, timeoutMs: 5000 });
    if (res.status !== 200) return false;
    const data = JSON.parse(res.body) as { models?: { name?: string; model?: string }[] };
    return (data.models ?? []).some((entry) => entry.name === config.ollama.model || entry.model === config.ollama.model);
  } catch (error) {
    if (error instanceof OllamaAbortedError) throw error;
    return false;
  }
};

const loadModel = async (signal: AbortSignal): Promise<void> => {
  const res = await request({
    method: "POST",
    url: `${config.ollama.url}/api/chat`,
    body: { model: config.ollama.model, messages: [], keep_alive: config.ollama.keepAlive, options: { num_ctx: config.ollama.numCtx } },
    signal,
    timeoutMs: config.ollama.loadTimeoutMs,
  });
  if (res.status === 404) throw missingModel();
  if (res.status >= 400) throw new OllamaError("failed", `Ollama konnte das Modell nicht laden (Status ${res.status}).`);
};

const preload = async (signal: AbortSignal, status: (text: string) => void): Promise<void> => {
  if (await modelLoaded(signal)) return;
  status("Das Modell wird geladen, das kann einige Minuten dauern …\n");
  await loadModel(signal);
};

const missingModel = (): OllamaError =>
  new OllamaError("model_missing", `Das Modell ${config.ollama.model} ist auf dem Rechner nicht vorhanden. Auf dem Rechner „ollama pull ${config.ollama.model}“ ausführen.`);

interface ChatChunk {
  message?: { content?: string; thinking?: string };
  done?: boolean;
  done_reason?: string;
  prompt_eval_count?: number;
  eval_count?: number;
  error?: string;
  queued?: boolean;
}

export const streamViaOllama = async (input: StreamInput): Promise<StreamResult> => {
  const status = (text: string): void => input.onThinking(text);
  let text = "";
  let thinking = "";
  try {
    try {
      await ensureAwake(input.signal, status);
      await preload(input.signal, status);
    } catch (error) {
      if (error instanceof OllamaAbortedError) throw new OllamaAbortedError({ text, thinking });
      if (error instanceof OllamaError) throw error;
      throw new OllamaError("unreachable", "Der Ollama-Rechner ist nicht erreichbar.");
    }

    const messages = [
      { role: "system", content: input.system.map((block) => block.text).join("\n\n") },
      ...input.messages.map((item) => ({ role: item.role, content: item.content })),
    ];
    let buffer = "";
    let last: ChatChunk | null = null;
    let failure: string | null = null;
    const handle = (line: string): void => {
      if (!line.trim()) return;
      let chunk: ChatChunk;
      try {
        chunk = JSON.parse(line) as ChatChunk;
      } catch {
        return;
      }
      if (chunk.queued) {
        status("Plaudi wartet, bis der PC frei ist. Andere Aufgaben haben Vorrang …\n");
        return;
      }
      if (chunk.error) {
        failure = chunk.error;
        return;
      }
      const delta = chunk.message?.content;
      const reasoning = chunk.message?.thinking;
      if (reasoning) {
        thinking += reasoning;
        input.onThinking(reasoning);
      }
      if (delta) {
        text += delta;
        input.onText(delta);
      }
      if (chunk.done) last = chunk;
    };

    let res;
    try {
      res = await request({
        method: "POST",
        url: `${config.ollama.url}/api/chat`,
        body: {
          model: config.ollama.model,
          messages,
          stream: true,
          keep_alive: config.ollama.keepAlive,
          options: { num_ctx: config.ollama.numCtx, temperature: input.temperature ?? config.ollama.temperature },
        },
        signal: input.signal,
        timeoutMs: config.ollama.firstTokenTimeoutMs + 20 * 60 * 1000,
        onData: (chunk) => {
          buffer += chunk.toString("utf8");
          let index = buffer.indexOf("\n");
          while (index >= 0) {
            handle(buffer.slice(0, index));
            buffer = buffer.slice(index + 1);
            index = buffer.indexOf("\n");
          }
        },
      });
    } catch (error) {
      if (error instanceof OllamaAbortedError) throw new OllamaAbortedError({ text, thinking });
      if (error instanceof OllamaError) throw error;
      throw new OllamaError("unreachable", "Die Verbindung zum Ollama-Rechner ist abgebrochen.");
    }
    if (buffer.trim()) handle(buffer);
    if (res.status === 404) throw missingModel();
    if (res.status >= 400) throw new OllamaError("failed", `Ollama hat die Anfrage abgelehnt (Status ${res.status}).`);
    if (failure) throw new OllamaError("failed", `Ollama meldet einen Fehler: ${String(failure).slice(0, 200)}`);

    const finished = last as ChatChunk | null;
    const reason = finished?.done_reason === "length" ? "max_tokens" : "end_turn";
    return {
      text,
      thinking,
      stopReason: reason,
      model: config.ollama.model,
      inputTokens: finished?.prompt_eval_count ?? 0,
      outputTokens: finished?.eval_count ?? 0,
    };
  } catch (error) {
    if (error instanceof OllamaAbortedError) throw new OllamaAbortedError({ text, thinking });
    throw error;
  }
};

export interface PcStatus {
  state: "off" | "starting" | "ready";
  error: string | null;
}

let starting: Promise<void> | null = null;
let startError: string | null = null;
let refreshing: Promise<void> | null = null;

const describeStartError = (error: unknown): string =>
  error instanceof OllamaError ? error.message : "Der PC konnte nicht gestartet werden.";

export const pcStatus = async (): Promise<PcStatus> => {
  if (starting) return { state: "starting", error: null };
  if (await probe(new AbortController().signal)) {
    startError = null;
    return { state: "ready", error: null };
  }
  return { state: "off", error: startError };
};

export const startPc = (): PcStatus => {
  if (!starting) {
    startError = null;
    const signal = new AbortController().signal;
    const quiet = (): void => undefined;
    starting = ensureAwake(signal, quiet)
      .then(() => preload(signal, quiet))
      .catch((error: unknown) => {
        startError = describeStartError(error);
        console.error("[pc]", error instanceof Error ? error.message : error);
      })
      .finally(() => {
        starting = null;
      });
  }
  return { state: "starting", error: null };
};

export const keepPcAwake = async (): Promise<void> => {
  if (starting) return;
  if (!refreshing) {
    const signal = new AbortController().signal;
    refreshing = probe(signal)
      .then((awake) => (awake ? loadModel(signal) : undefined))
      .catch((error: unknown) => console.error("[pc]", error instanceof Error ? error.message : error))
      .finally(() => {
        refreshing = null;
      });
  }
  await refreshing;
};
