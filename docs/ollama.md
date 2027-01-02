# Anbindung an Ollama

Plaudi beantwortet Nachrichten ausschließlich über einen Ollama-Server im eigenen Netz. Es braucht weder API-Schlüssel noch Konto bei einem Anbieter, die Chatinhalte verlassen das eigene Netz nicht. Plaudi spricht die native Schnittstelle (`/api/chat` mit Streaming, `/api/tags`, `/api/ps`).

## PC einschalten und ausschalten

| Endpunkt | Aufgabe |
| --- | --- |
| `GET /api/pc/status` | `off`, `starting` oder `ready`. Verlängert die Sitzung nicht |
| `POST /api/pc/wake` | Weckt den Rechner und lädt das Modell im Hintergrund |
| `POST /api/pc/typing` | Verlängert `keep_alive`, weckt keinen ausgeschalteten Rechner |

Solange der Status nicht `ready` ist, zeigt die Oberfläche nur den Knopf „PC einschalten“. Der Entwurf im Eingabefeld bleibt erhalten. Beim Tippen meldet das Frontend höchstens alle 20 Sekunden `typing`. Plaudi schaltet den Rechner nicht selbst aus: Nach `OLLAMA_KEEP_ALIVE` (4 Minuten) entlädt Ollama das Modell, danach muss der Rechner bei Leerlauf selbst ausschalten.

## Ablauf einer Antwort

1. `GET /api/tags` mit 3 Sekunden Frist. Antwortet der Rechner, geht es bei Schritt 4 weiter.
2. Sonst `POST <OLLAMA_WAKE_URL>` mit `{"target": "<OLLAMA_WAKE_TARGET>"}` und `OLLAMA_WAKE_TOKEN` als Bearer-Token.
3. `/api/tags` mit wachsendem Abstand abfragen (2 s, ×1,5, höchstens 15 s), höchstens `OLLAMA_WAKE_TIMEOUT_SECONDS`. Gleichzeitige Anfragen wecken nur einmal.
4. `GET /api/ps`: Ist das Modell nicht geladen, wird es mit einer leeren `/api/chat`-Anfrage vorgeladen.
5. `POST /api/chat` mit `stream: true`, `options.num_ctx`, `options.temperature` und `keep_alive`.

Die Statusmeldungen zu Wecken, Laden und Warten erscheinen im Denken-Bereich und werden nicht gespeichert.

## Vorrang anderer Aufrufer

Nach der Anmeldung erscheint der Hinweis „Andere Dinge haben Vorrang“. Nach „Verstanden“ kommt er je Benutzer erst 7 Tage später wieder (geprüft beim Laden der Seite).

Liegt vor Ollama ein Vorrang-Proxy, sendet er `{"queued": true}`, solange andere Aufrufer Vorrang haben. Plaudi zeigt dann „Plaudi wartet, bis der PC frei ist“.

## Antworttempo

Das Tempo bestimmt vor allem, ob das Modell ganz in den Grafikspeicher passt (`curl <OLLAMA_URL>/api/ps`: `size_vram` gegen `size`). Gemessen am 02.01.2027 mit `gemma3:27b-it-q8_0` auf einer RTX 3080 Ti (12 GB): 9,5 von 29,5 GB auf der GPU, 3 bis 4 Tokens pro Sekunde. Ein Modell, das ganz in den Speicher passt, ist um ein Vielfaches schneller.

Ollama übernimmt den Anfang eines Prompts aus dem Cache (gemessen 1 statt 11 Sekunden bei rund 3 750 Tokens). Deshalb steht Gleichbleibendes vorn (Basisprompt mit Datum, eigene Anweisungen) und der Wissensauszug hinten, mit fester Reihenfolge der Dateien. Der Basisprompt verlangt knappe Antworten.

## Kontext und Titel

Das Verlaufsbudget richtet sich nach `OLLAMA_NUM_CTX`: `MAX_CONTEXT_CHARS` ist standardmäßig `(num_ctx − 4096) × 2,8` Zeichen, bei 16384 also 34 406. Der Chat-Titel wird aus der ersten Nachricht abgeleitet.

## Fehlersuche

| Meldung | Ursache | Lösung |
| --- | --- | --- |
| „nicht erreichbar und es ist kein Wecken eingerichtet“ | `OLLAMA_WAKE_URL` oder `OLLAMA_WAKE_TOKEN` fehlt | Beide setzen |
| „Das Wecken des Rechners ist fehlgeschlagen (Status 401)“ | Wake-Token falsch | Token und `OLLAMA_WAKE_TARGET` prüfen |
| „nach dem Wecken nicht rechtzeitig bereit“ | Wake-on-LAN aus oder Ollama startet nicht | BIOS und `systemctl status ollama` prüfen |
| „Modell … nicht vorhanden“ | Modell nicht heruntergeladen | `ollama pull <Modell>` |
| „Verbindung abgebrochen“ | Rechner ging aus oder Ollama wurde neu gestartet | Auto-Suspend und Ollama-Log prüfen |
