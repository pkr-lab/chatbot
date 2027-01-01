import { memo, useState } from "react";
import { api } from "../api";
import type { Message } from "../types";
import { formatDateTime, formatTokens } from "../utils";
import { CopyButton } from "./CopyButton";
import { Icon } from "./Icon";
import { LazyMarkdown } from "./LazyMarkdown";

interface MessageItemProps {
  message: Message;
  showThinking: boolean;
  canRegenerate: boolean;
  onRegenerate: () => void;
}

export const Thinking = ({ text, open = false }: { text: string; open?: boolean }) => (
  <details className="thinking" open={open}>
    <summary>
      <Icon name="brain" size={15} />
      <span>Denkprozess</span>
      <Icon name="chevron" size={14} />
    </summary>
    <div className="thinking-body">{text}</div>
  </details>
);

const stopNote = (reason: string | null): string | null => {
  if (reason === "aborted") return "Antwort abgebrochen";
  if (reason === "max_tokens") return "Antwort wegen Token-Limit abgeschnitten";
  return null;
};

const Rating = ({ id, initial }: { id: number; initial: number }) => {
  const [rating, setRating] = useState(initial);

  const rate = (value: number): void => {
    const next = rating === value ? 0 : value;
    setRating(next);
    api.rate(id, next).catch(() => setRating(rating));
  };

  return (
    <>
      <button type="button" className="icon-button rate" aria-pressed={rating === 1} onClick={() => rate(1)} aria-label="Gute Antwort" title="Gute Antwort">
        <Icon name="thumbUp" size={16} />
      </button>
      <button
        type="button"
        className="icon-button rate"
        aria-pressed={rating === -1}
        onClick={() => rate(-1)}
        aria-label="Schlechte Antwort"
        title="Schlechte Antwort: Frage und Antwort sieht dann der Admin"
      >
        <Icon name="thumbDown" size={16} />
      </button>
      {rating === -1 ? <span className="meta" role="status">Frage und Antwort sieht jetzt der Admin</span> : null}
    </>
  );
};

export const MessageItem = memo(({ message, showThinking, canRegenerate, onRegenerate }: MessageItemProps) => {
  if (message.role === "user") {
    return (
      <article className="message user" aria-label="Deine Nachricht">
        <div className="bubble">{message.content}</div>
        <div className="message-actions">
          <CopyButton text={message.content} />
        </div>
      </article>
    );
  }

  const note = stopNote(message.stop_reason);
  const meta = message.output_tokens ? `${formatTokens(message.output_tokens)} Tokens` : "";

  return (
    <article className="message assistant" aria-label="Antwort von Plaudi">
      {showThinking && message.thinking ? <Thinking text={message.thinking} /> : null}
      <LazyMarkdown text={message.content} />
      {note ? <p className="note">{note}</p> : null}
      {message.sources ? <p className="sources">Quellen: {message.sources.split("\n").join(" · ")}</p> : null}
      <div className="message-actions">
        <CopyButton text={message.content} />
        <Rating id={message.id} initial={message.rating ?? 0} />
        {canRegenerate ? (
          <button type="button" className="icon-button" onClick={onRegenerate} aria-label="Neu generieren" title="Neu generieren">
            <Icon name="refresh" size={16} />
          </button>
        ) : null}
        <span className="meta" title={formatDateTime(message.created_at)}>
          {meta}
        </span>
      </div>
    </article>
  );
});

MessageItem.displayName = "MessageItem";
