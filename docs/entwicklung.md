# Entwicklung

## Voraussetzungen

Node.js 22 oder neuer. Docker ist nur für das Image nötig.

## Lokal starten

```bash
npm run install:all
OLLAMA_URL=http://127.0.0.1:11434 npm run dev:backend
npm run dev:frontend
```

Das Backend läuft auf Port 3000, Vite auf 5173 und leitet `/api` an das Backend weiter. Daten liegen in `backend/data`.

## Build und Prüfung

```bash
npm run typecheck
npm run build
```

Nach dem Build kann das Backend mit `PUBLIC_DIR=../frontend/dist node backend/dist/index.js` das Frontend selbst ausliefern.

## Tests

`node tests/security.mjs`, `node tests/session-expiry.mjs` und `node tests/ollama.mjs` im Ordner `backend` nach dem Build. Sie stellen Ollama, Wake-Dienst und Mail selbst nach.

## Konventionen

- Keine Kommentare im Quelltext, Erklärungen stehen in dieser Dokumentation.
- Benennungen und Oberflächentexte sind deutsch bzw. englisch im Code, deutsch in der Oberfläche.
- Neue Umgebungsvariablen werden in `config.ts` ergänzt und in [deployment.md](deployment.md) dokumentiert.
