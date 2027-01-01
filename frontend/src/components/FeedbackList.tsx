import { useEffect, useState } from "react";
import { api } from "../api";
import type { Feedback } from "../types";
import { formatDateTime } from "../utils";

export const FeedbackList = () => {
  const [items, setItems] = useState<Feedback[] | null>(null);

  useEffect(() => {
    api.feedback().then(setItems, () => setItems([]));
  }, []);

  return (
    <section>
      <h3>Schlecht bewertete Antworten</h3>
      <p className="hint">{items?.length === 0 ? "Noch keine." : "Die letzten 30, ohne Namen."}</p>
      {items?.map((item) => (
        <details key={item.message_id} className="memory-preview">
          <summary>
            {formatDateTime(item.created_at)}: {item.question.slice(0, 80)}
          </summary>
          <pre>{`Frage: ${item.question}\n\nAntwort: ${item.answer}\n\nQuellen: ${item.sources?.split("\n").join(", ") ?? "keine"}`}</pre>
        </details>
      ))}
    </section>
  );
};
