# Frontend

React 19, TypeScript, Vite. Quellcode in `frontend/src`, Build nach `frontend/dist`, im Image unter `/app/public`. Es gibt keine UI-Bibliothek, das gesamte Styling steht in `styles.css` und nutzt CSS-Variablen für Hell, Dunkel und Systemmodus.

## Dateien

| Datei | Aufgabe |
| --- | --- |
| `main.tsx` | Startet den Bootstrap-Request noch vor dem Rendern und lädt den Markdown-Chunk im Leerlauf vor |
| `components/SecondFactor.tsx` | Authenticator-App einrichten und abschalten, gemerkte Geräte vergessen (in den Einstellungen) |
| `App.tsx` | Zustände Laden, Anmeldung, Fehler, bereit. Das Layout (`Shell`) fügt Seitenleiste, Chat und Eingabe zusammen |
| `api.ts` | REST-Client, Bootstrap-Prefetch, SSE-Parser (`streamRequest`) |
| `hooks/useChatApp.ts` | Gesamte Logik: Chats, Nachrichten, Streaming, Abbruch, Wiederholen, Suche, Kontext |
| `hooks/useTheme.ts` | Hell, Dunkel oder System, gespeichert im `localStorage` |
| `components/Sidebar.tsx` | Logo, Chatliste mit Gruppen, Suche, Umbenennen, Anheften, Löschen |
| `hooks/useViewportHeight.ts` | Passt die Höhe auf Touch-Geräten an die eingeblendete Tastatur an |
| `hooks/usePc.ts` | PC-Status abfragen, einschalten, Tippen melden |
| `components/AdminPanel.tsx` | Admin-Panel (Knopf in der Seitenleiste, nur für Admins) mit den Reitern „Negative Antworten“ und „Zugriff“ |
| `components/FeedbackList.tsx` | Schlecht bewertete Antworten, offen oder erledigt |
| `components/UserAdmin.tsx` | Benutzer anlegen, sperren aufheben, Rollen, Einladungen |
| `components/Modal.tsx` | Gemeinsamer Dialograhmen mit Fokusfalle und Escape |
| `components/PriorityNotice.tsx` | Wöchentlicher Hinweis, dass andere Aufgaben Vorrang haben |
| `components/PcGate.tsx` | Bildschirm mit „PC einschalten“, solange der PC nicht bereit ist |
| `components/ContextMeter.tsx` | Kontextbelegung und Verlauf unter dem Eingabefeld |
| `components/ChatView.tsx` | Nachrichtenliste, Auto-Scroll, Leerzustand, Fehler- und Hinweisbanner |
| `components/Markdown.tsx` | Markdown mit GFM, Syntaxhervorhebung, Kopieren-Button an Codeblöcken |
| `components/SettingsDialog.tsx` | Eigene Anweisungen, Passwort ändern, Abmelden auf allen Geräten |

## Ablauf und Zustand

- **Start**: `GET /api/bootstrap` liefert Konfiguration, Einstellungen, Chatliste und den geöffneten Chat in einer Anfrage. Ein `401` zeigt die Anmeldung.
- **Senden**: Die Nutzernachricht erscheint sofort (optimistisch, negative ID) und wird durch das `user`-Ereignis ersetzt.
- **Streaming**: Textteile werden gesammelt und höchstens einmal pro Bildschirmaktualisierung gerendert (`requestAnimationFrame`).
- **Verbindungsverlust**: Endet der Stream ohne `done`, `stopped` oder `error`, fragt das Frontend den Chat alle 1,5 Sekunden ab, bis `busy` falsch ist. Das gilt auch nach einem Neuladen während einer Antwort.
- **Wechsel des Chats während einer Antwort** bricht nichts ab. Die Seitenleiste zeigt einen pulsierenden Punkt am laufenden Chat.
- **Wissensbefehle**: Über dem Eingabefeld stehen die Befehle aus `config.commands` (etwa `/dlrg`, `/einsatz`) als Umschalter.
- **Warten**: Ab 3 Sekunden zeigt die Wartanzeige die verstrichene Zeit.
- **Update bei offenem Tab**: Lässt sich ein Chunk nach einem neuen Deployment nicht mehr laden (`vite:preloadError`), lädt die Seite einmal neu.
- **Routing**: `/c/<id>` mit der History-API, der Server liefert für diese Pfade `index.html`.

## Ladezeit

- Nur der Kern (React, Layout) liegt im Hauptbündel (ca. 80 KB gzip). Markdown, Syntaxhervorhebung (ca. 100 KB gzip) Einstellungsdialog und Admin-Panel sind eigene Chunks. Bis der Markdown-Chunk da ist, wird der Text als einfacher Text angezeigt.
- Der Bootstrap-Request startet vor dem Rendern, es gibt keine Kaskade aus Einzelabfragen.
- Systemschriften, keine externen Anfragen. Das Logo hat feste Abmessungen und verursacht keinen Layoutsprung.
- Gehashte Assets mit `immutable`, gzip-Kompression, SQLite im WAL-Modus.

## Barrierefreiheit

Beschriftete Schaltflächen, sichtbarer Fokus, `role="dialog"` mit Fokusfalle und Escape in den Dialogen, `role="alert"` bei Fehlern, reduzierte Animationen bei `prefers-reduced-motion`, ausreichende Kontraste in beiden Themes.

## Handy

- Auf Touch-Geräten sind Knöpfe mindestens 40 px groß und Eingabefelder 16 px (kein Auto-Zoom auf dem iPhone).
- Ränder berücksichtigen Notch und Home-Leiste.
- `public/manifest.webmanifest`: Plaudi lässt sich zum Home-Bildschirm hinzufügen und startet dann ohne Browserleiste.
- In der Seitenleiste zeigt nur der geöffnete Chat die Knöpfe zum Umbenennen, Anheften und Löschen.

## Logo

`frontend/public/logo.png` wird in der Seitenleiste (mobil in der Kopfzeile), auf den Anmelde- und Reset-Seiten, im Leerzustand und in den Mails verwendet. `favicon.png` und `apple-touch-icon.png` liegen daneben.

Das Logo (Schrift Z003 mit Wellenschwung) erzeugt `tools/prepare-logo/make-logo.py`, nötig sind Python mit Pillow und `fonts-urw-base35`:

```bash
python3 tools/prepare-logo/make-logo.py
```

Soll stattdessen ein eigenes Original verwendet werden:

```bash
cd tools/prepare-logo
npm install
npm start -- /pfad/zum/original.png
```

Dieses Werkzeug schneidet Ränder ab, macht weißen Hintergrund transparent und schreibt dieselben drei Dateien. Danach `docker compose up -d --build`.
