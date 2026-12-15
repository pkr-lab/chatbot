# Betrieb mit Ollama auf einem eigenen Rechner

Mit `AI_BACKEND=ollama` beantwortet Plaudi Nachrichten über einen Ollama-Server im eigenen Netz. Es braucht weder API-Schlüssel noch Konto bei einem Anbieter. Plaudi spricht die native Ollama-Schnittstelle (`/api/chat` mit Streaming, `/api/tags`, `/api/ps`).

## Ablauf einer Antwort

1. `GET /api/tags` mit 3 Sekunden Frist. Antwortet der Rechner, geht es bei Schritt 4 weiter.
2. Schläft der Rechner und sind `OLLAMA_WAKE_URL` und `OLLAMA_WAKE_TOKEN` gesetzt, sendet Plaudi `POST <OLLAMA_WAKE_URL>` mit `{"target": "<OLLAMA_WAKE_TARGET>"}` und dem Token als `Authorization: Bearer`. Ohne Wake-Konfiguration scheitert die Antwort mit „nicht erreichbar“.
3. Plaudi fragt `/api/tags` mit wachsendem Abstand (2 s, ×1,5, höchstens 15 s), bis der Rechner antwortet, höchstens `OLLAMA_WAKE_TIMEOUT_SECONDS` (180 s). Mehrere gleichzeitige Anfragen wecken nur einmal.
4. `GET /api/ps`: Ist das Modell nicht geladen, wird es mit einer leeren `/api/chat`-Anfrage vorgeladen (bis `OLLAMA_LOAD_TIMEOUT_SECONDS`, 900 s). Bei großen Modellen dauert das mehrere Minuten.
5. `POST /api/chat` mit `stream: true`, `options.num_ctx`, `options.temperature` und `keep_alive`. Text und, falls das Modell es liefert, Denken werden an den Browser weitergereicht.

Die Statusmeldungen „Der Rechner wird geweckt …“ und „Das Modell wird geladen …“ erscheinen im Denken-Bereich der Antwort und werden nicht gespeichert.

## Unterschiede zum API-Betrieb

| Bereich | Verhalten |
| --- | --- |
| Verlauf | Das Budget richtet sich nach `OLLAMA_NUM_CTX`: `MAX_CONTEXT_CHARS` ist standardmäßig `(num_ctx − 4096) × 2,8` Zeichen, bei 16384 also 34 399 |
| Kontextanzeige | Zeigt `OLLAMA_NUM_CTX` als Fenster |
| Chat-Titel | Aus der ersten Nachricht abgeleitet, kein zusätzlicher Modellaufruf |
| Limits | Es gibt keine Nutzungslimits, die Anzeige zeigt nur, ob der Rechner zuletzt erreichbar war |
| Mehrere Konten, Fallback | Entfallen |
| Datenschutz | Die Chatinhalte verlassen das eigene Netz nicht |

## Fehlersuche

| Meldung | Ursache | Lösung |
| --- | --- | --- |
| „nicht erreichbar und es ist kein Wecken eingerichtet“ | Rechner schläft oder ist aus, `OLLAMA_WAKE_URL` fehlt | Wake-Dienst eintragen oder den Rechner starten |
| „Das Wecken des Rechners ist fehlgeschlagen (Status 401/403)“ | Wake-Token falsch oder Ziel nicht erlaubt | Token und `OLLAMA_WAKE_TARGET` prüfen |
| „nach dem Wecken nicht rechtzeitig bereit“ | Wake-on-LAN im BIOS aus, Rechner startet nicht, Ollama-Dienst startet nicht | BIOS-Einstellungen und `systemctl status ollama` prüfen, `OLLAMA_WAKE_TIMEOUT_SECONDS` erhöhen |
| „Modell … nicht vorhanden“ | Modell nicht heruntergeladen | Auf dem Rechner `ollama pull <Modell>` |
| Antwort bricht ab, „Verbindung abgebrochen“ | Rechner ist während der Antwort in den Ruhezustand gegangen oder Ollama wurde neu gestartet | Auto-Suspend des Rechners prüfen |
