# Plaudi: Dokumentation

Selbst gehosteter Chatbot mit eigenem Ollama-Rechner, Chatverlauf je Chat. Das Projekt besteht aus einem Node.js-Backend (Express, SQLite), einem React-Frontend und läuft als einzelner Docker-Container.

| Dokument | Inhalt |
| --- | --- |
| [architektur.md](architektur.md) | Überblick, Verzeichnisstruktur, Datenfluss einer Nachricht |
| [ollama.md](ollama.md) | Anbindung an Ollama, PC einschalten, Vorrang, Modell und Kontext |
| [verlauf.md](verlauf.md) | Verlauf je Chat und Kontextbudget |
| [api.md](api.md) | REST-Schnittstelle und Server-Sent-Events-Protokoll |
| [backend.md](backend.md) | Module des Backends im Detail |
| [frontend.md](frontend.md) | Aufbau des Frontends, Zustandsverwaltung, Streaming |
| [anmeldung.md](anmeldung.md) | Anmeldung per E-Mail-Code, Benutzerverwaltung, Mail-Anbindung |
| [sicherheit.md](sicherheit.md) | Sicherheitsbewertung, Prüfergebnisse, Checkliste für den Betrieb im Internet |
| [deployment.md](deployment.md) | Docker, Compose, Umgebungsvariablen, Reverse Proxy, Backup, Sicherheit |
| [entwicklung.md](entwicklung.md) | Lokale Entwicklung, Build, Tests mit nachgestelltem Ollama |

## Schnellstart

```bash
cp .env.example .env
```

In `.env` `OLLAMA_URL`, die Wake-Werte, `ADMIN_EMAIL` und die Mail-Anbindung eintragen.

```bash
docker compose up -d --build
```

Die Oberfläche ist danach unter `http://<server>:3000` erreichbar.
