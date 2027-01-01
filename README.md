# Plaudi

Selbst gehosteter Chat mit eigenem Ollama-Rechner: eigener Verlauf je Chat, Anzeige der Kontextbelegung, Rechner per Knopfdruck einschalten. Läuft als einzelner Docker-Container.

```bash
cp .env.example .env
docker compose up -d --build
```

In `.env` `OLLAMA_URL`, die Wake-Werte, `ADMIN_EMAIL` und die Mail-Anbindung eintragen. Die Anmeldung erfolgt per E-Mail-Code. Danach `http://<server>:3000` öffnen.

Die vollständige Dokumentation steht in [docs](docs/README.md).
