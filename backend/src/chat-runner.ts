import type { Response } from "express";
import { config } from "./config.js";
import {
  deleteMessage,
  getChat,
  insertMessage,
  lastMessage,
  type ChatRow,
  type MessageRow,
} from "./db.js";
import { describeError } from "./llm.js";
import { OllamaAbortedError, streamViaOllama } from "./ollama.js";
import { buildHistory, buildSystem, missingCommandNotice } from "./prompt.js";

const HEARTBEAT_MS = 15000;

const busy = new Map<string, AbortController>();

export const isBusy = (chatId: string): boolean => busy.has(chatId);

export const stopChat = (chatId: string): boolean => {
  const controller = busy.get(chatId);
  if (!controller) return false;
  controller.abort();
  return true;
};

const openStream = (res: Response): void => {
  res.status(200).set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
};

const emit = (res: Response, event: string, data: unknown): void => {
  if (res.writableEnded || res.destroyed) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
};

export interface RunOptions {
  chatId: string;
  userId: number;
  userMessage?: MessageRow;
}

export const runCompletion = async (res: Response, options: RunOptions): Promise<void> => {
  const { chatId, userId, userMessage } = options;
  const controller = new AbortController();
  busy.set(chatId, controller);
  openStream(res);

  const release = (): void => {
    busy.delete(chatId);
  };

  const heartbeat = setInterval(() => {
    if (!res.writableEnded && !res.destroyed) res.write(": keep-alive\n\n");
  }, HEARTBEAT_MS);

  try {
    if (userMessage) emit(res, "user", userMessage);

    const notice = missingCommandNotice(chatId);
    if (notice) {
      const message = insertMessage({ chat_id: chatId, role: "assistant", content: notice, stop_reason: "end_turn" });
      emit(res, "done", { message, chat: getChat(chatId) });
      return;
    }

    const { blocks: system, sources } = buildSystem(userId, chatId);
    const sourceList = sources.length > 0 ? sources.join("\n") : null;
    const history = buildHistory(chatId, system.reduce((sum, block) => sum + block.text.length, 0));

    let result;
    try {
      result = await streamViaOllama({
        system,
        messages: history,
        temperature: sources.length > 0 ? config.ollama.knowledgeTemperature : config.ollama.temperature,
        signal: controller.signal,
        onText: (delta) => emit(res, "delta", { text: delta }),
        onThinking: (delta) => emit(res, "thinking", { text: delta }),
      });
    } catch (error) {
      if (error instanceof OllamaAbortedError) {
        const stored = error.partial.text.trim()
          ? insertMessage({
              chat_id: chatId,
              role: "assistant",
              content: error.partial.text,
              thinking: error.partial.thinking || null,
              stop_reason: "aborted",
              sources: sourceList,
              model: config.ollama.model,
            })
          : null;
        emit(res, "stopped", { message: stored, chat: getChat(chatId) });
        return;
      }
      const described = describeError(error);
      console.error("[llm]", error instanceof Error ? error.message : error);
      emit(res, "error", { message: described.message });
      return;
    }

    if (!result.text.trim()) {
      emit(res, "error", {
        message:
          result.stopReason === "max_tokens"
            ? "Das Token-Limit wurde erreicht, bevor eine Antwort entstanden ist. Erhöhe OLLAMA_NUM_CTX oder beginne einen neuen Chat."
            : "Das Modell hat keine Antwort geliefert. Bitte erneut versuchen.",
      });
      return;
    }

    const stored = insertMessage({
      chat_id: chatId,
      role: "assistant",
      content: result.text,
      thinking: result.thinking || null,
      stop_reason: result.stopReason,
      model: result.model,
      input_tokens: result.inputTokens,
      output_tokens: result.outputTokens,
      sources: sourceList,
    });

    const chat = getChat(chatId) as ChatRow;
    emit(res, "done", { message: stored, chat });
  } catch (error) {
    console.error("[chat-runner]", error);
    emit(res, "error", { message: "Unerwarteter Serverfehler." });
  } finally {
    clearInterval(heartbeat);
    release();
    if (!res.writableEnded) res.end();
  }
};

export const dropTrailingAssistant = (chatId: string): void => {
  const last = lastMessage(chatId);
  if (last && last.role === "assistant") deleteMessage(last.id);
};
