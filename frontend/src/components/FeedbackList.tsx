import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import type { Feedback } from "../types";
import { formatDateTime } from "../utils";
import { LazyMarkdown } from "./LazyMarkdown";

export const FeedbackList = () => {
  const [items, setItems] = useState<Feedback[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(false);

  const load = useCallback(() => {
    setError(null);
    api.feedback().then(setItems, (failure: unknown) => setError(failure instanceof Error ? failure.message : "Laden fehlgeschlagen."));
  }, []);

  useEffect(load, [load]);

  const resolve = (item: Feedback): void => {
    setError(null);
    api.resolveFeedback(item.message_id, item.resolved_at === null).then(load, (failure: unknown) =>
      setError(failure instanceof Error ? failure.message : "Speichern fehlgeschlagen."),
    );
  };

  const open = items?.filter((item) => item.resolved_at === null) ?? [];
  const resolved = items?.filter((item) => item.resolved_at !== null) ?? [];
  const shown = showResolved ? resolved : open;

  return (
    <section>
      <p className="hint">Mit Daumen runter bewertete Antworten, ohne Namen. Wird der Chat gelöscht, verschwindet auch der Eintrag.</p>
      <div className="filter" role="group" aria-label="Anzeige">
        <button type="button" aria-pressed={!showResolved} onClick={() => setShowResolved(false)}>
          Offen ({open.length})
        </button>
        <button type="button" aria-pressed={showResolved} onClick={() => setShowResolved(true)}>
          Erledigt ({resolved.length})
        </button>
        <button type="button" onClick={load}>
          Aktualisieren
        </button>
      </div>
      {error ? (
        <p className="over" role="alert">
          {error}
        </p>
      ) : null}
      {items === null && !error ? <p className="hint">Lade…</p> : null}
      {items !== null && shown.length === 0 ? <p className="hint">{showResolved ? "Noch nichts erledigt." : "Keine offenen Einträge."}</p> : null}
      {shown.map((item) => (
        <article key={item.message_id} className="feedback-card">
          <header>
            <time>{formatDateTime(item.created_at)}</time>
            <button type="button" className="text-button" onClick={() => resolve(item)}>
              {item.resolved_at === null ? "Erledigt" : "Wieder öffnen"}
            </button>
          </header>
          <p className="feedback-question">{item.question}</p>
          <div className="feedback-answer">
            <LazyMarkdown text={item.answer} />
          </div>
          <p className="sources">Quellen: {item.sources?.split("\n").join(" · ") ?? "keine"}</p>
        </article>
      ))}
    </section>
  );
};
