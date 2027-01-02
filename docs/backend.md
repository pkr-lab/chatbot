# Backend

Node.js 22, TypeScript, Express 5, `better-sqlite3`. Quellcode in `backend/src`, Build nach `backend/dist`.

| Modul | Aufgabe |
| --- | --- |
| `config.ts` | Liest alle Umgebungsvariablen, validiert sie und liefert ein unveränderliches `config`-Objekt. |
| `db.ts` | Öffnet SQLite (WAL-Modus, Fremdschlüssel), legt das Schema an, kapselt alle SQL-Statements als vorbereitete Abfragen |
| `auth.ts` | Anmeldung per E-Mail-Code, serverseitige Sitzungen, Begrenzungen, Herkunftsschutz, Benutzerverwaltung |
| `mailer.ts` | Mailversand über Webhook, SMTP oder Konsole |
| `ollama.ts` | Streaming-Aufruf, Wecken, Vorladen, PC-Status, Tipp-Meldung |
| `llm.ts` | Titel aus der ersten Nachricht, Kontextfenster, Fehlertexte |
| `knowledge.ts` | Wählt per Befehl und Stichwort die passenden Wissensdateien |
| `prompt.ts` | Systemprompt und Verlauf je Chat |
| `chat-runner.ts` | Ablauf einer Antwort: SSE öffnen, streamen, speichern, Abbruch. Verwaltet laufende Antworten je Chat |
| `routes.ts` | REST-Endpunkte, Eingabevalidierung |
| `index.ts` | Express-Setup, Sicherheits-Header, Komprimierung und Caching statischer Dateien, SPA-Fallback, geordnetes Herunterfahren |

## Besonderheiten

- **Wissen nur auf Befehl**: Steht in `plaudi.json` ein Block `befehle` (Name → Ordner-Präfixe), lädt Plaudi Wissen nur auf einen Befehl wie `/einsatz`. Er gilt für den ganzen Chat, der zuletzt genannte zählt. Hat ein Chat noch keinen Befehl und trifft die Frage eine Wortliste aus dem Block `hinweis` (Befehl → Regex), antwortet Plaudi mit einem festen Hinweis statt mit dem Modell. Ausgenommen sind Nachrichten über 300 Zeichen und Textaufgaben („Formuliere …“, „Übersetze …“). Ohne den Block zählen wie bisher nur die Stichwörter.
- **Laufende Antworten** liegen in einer `Map` von Chat-ID auf `AbortController`. `POST /stop` bricht darüber ab. Trennt der Browser die Verbindung, läuft die Antwort weiter.
- **Heartbeat**: Alle 15 Sekunden wird ein SSE-Kommentar gesendet, damit Proxys die Verbindung nicht schließen.
- **Statische Dateien**: Dateien unter `/assets` sind inhaltsadressiert und werden mit `immutable` ein Jahr gecacht. `index.html` wird nie gecacht. Antworten werden gzip-komprimiert, die API (inklusive Streams) nicht.
- **Fehler** werden im Log mit Präfix `[llm]` oder `[chat-runner]` ausgegeben, dem Nutzer wird nur ein verständlicher Text gezeigt.
- **Herunterfahren**: `SIGTERM` schließt den Server und die Datenbank, nach spätestens 5 Sekunden wird beendet.
