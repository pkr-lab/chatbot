# Sicherheitsbewertung

Stand der Prüfung: automatisierte Tests (`backend/tests/security.mjs`, `backend/tests/second-factor.mjs` (Gerät merken, kopierte Cookies, Authenticator-App) und `backend/tests/session-expiry.mjs`) plus Durchsicht des Codes. `npm audit` meldet für Backend und Frontend keine bekannten Schwachstellen in den Produktionsabhängigkeiten.

```bash
cd backend && npm run build && node tests/security.mjs && node tests/second-factor.mjs
```

Der Test startet einen Server mit Webhook-Mailempfänger und prüft unter anderem:

- Alle geschützten Routen liefern ohne Sitzung `401`, Admin-Routen für normale Benutzer `403`.
- Unbekannte und bekannte Adressen erhalten dieselbe Antwort, an unbekannte geht keine Mail.
- Falsche, abgelaufene, wiederverwendete und fremde Codes scheitern. Nach 5 Fehlversuchen ist auch der richtige Code gesperrt.
- Cookie ist `HttpOnly` und `SameSite=Strict`, erfundene oder manipulierte Token werden abgelehnt.
- Fremde Origin und Cross-Site-Anfragen werden mit `403` abgelehnt.
- Benutzer sehen und ändern keine Chats anderer (`404` auf allen Pfaden), Einstellungen sind getrennt.
- Abmelden, Abmelden aller Geräte und Entfernen eines Benutzers beenden Sitzungen sofort.
- Begrenzungen je Adresse und je IP greifen. Codes stehen nicht im Log.

## Ergebnis

Für den Betrieb im Internet **geeignet, wenn die Bedingungen unten erfüllt sind**. Der Schutz gegen unbefugten Zugriff beruht auf der Allowlist, dem Einmalcode und serverseitigen Sitzungen. Die Anwendung terminiert kein TLS und ist ohne HTTPS nicht für das Internet gedacht.

## Bedingungen für den Internet-Betrieb

1. **HTTPS über einen Reverse Proxy** (Caddy, nginx, Traefik), `COOKIE_SECURE=true`, `TRUST_PROXY=1`. Der Port 3000 gehört nicht ins Internet.
2. **Mail-Zustellung absichern**: Wer das Postfach einer freigeschalteten Adresse übernimmt, kann sich anmelden. Für Administratoren Postfächer mit eigener 2FA verwenden. SPF, DKIM und DMARC der Absenderdomain einrichten.
3. **`.env` und Volume schützen**: Schlüssel und Datenbank liegen im Klartext auf dem Host (Dateirechte, Festplattenverschlüsselung, Backups verschlüsseln).
4. **Updates** regelmäßig einspielen (`docker compose up -d --build`, Basis-Image aktualisieren).

## Bekannte Grenzen

- **Mail als zweiter Faktor.** Bei Konten ohne Authenticator-App kommt rein, wer das Postfach besitzt, denn Passwort-Reset und Code gehen dorthin. Für Administratoren die App einrichten.
- **Keine echte Gerätebindung.** „Gerät“ heißt: Cookie plus Betriebssystem und Browserfamilie. Wer die Cookies stiehlt und den User-Agent nachahmt, ist nicht unterscheidbar. Ein gestohlenes Sitzungs-Cookie gilt dann ohne Passwort bis zu 7 Tage ungenutzt bzw. 30 Tage insgesamt, ein Geräte-Cookie zusammen mit dem Passwort ohne zweiten Faktor. Abhilfe wären Passkeys (WebAuthn).
- **Lange Sitzungen.** NIST SP 800-63B empfiehlt für diese Stufe eine erneute Anmeldung nach spätestens 24 Stunden. Plaudi erlaubt bewusst 30 Tage. Kürzer geht über `SESSION_IDLE_HOURS` und `SESSION_MAX_HOURS`.
- **Sperrung durch Dritte.** Wer eine E-Mail-Adresse kennt, kann das Konto nur mit 20 Fehleingaben von mindestens sieben IP-Adressen für 24 Stunden sperren. Der Zugriff selbst wird dadurch nicht möglich. Administratoren und der Reset per Mail heben die Sperre auf.
- **Begrenzungen im Arbeitsspeicher.** Sie gelten je Container und werden bei einem Neustart zurückgesetzt. Mehrere Container hinter einem Load Balancer würden sie nicht teilen.
- **Keine Protokollierung ins Audit-System.** Anmeldungen und Admin-Aktionen stehen im Container-Log, ohne Codes.
- **Daten an Dritte.** Chatinhalte gehen nur an den eigenen Ollama-Rechner.
- **Keine Passwort-Wiederherstellung nötig, aber ein Notzugang fehlt.** Ist der Mailversand ausgefallen, ist die Anmeldung nicht möglich. Dann `MAIL_TRANSPORT=console` kurzzeitig setzen und den Code aus dem Log lesen.

## Umgesetzte Maßnahmen im Überblick

| Bereich | Maßnahme |
| --- | --- |
| Zugang | Allowlist, Passwort (scrypt) plus Einmalcode (HMAC, an den Ablauf gebunden), Sperre nach 3 Fehlversuchen je IP oder 20 je Konto für 24 Stunden (persistent), keine Benutzer-Enumeration |
| Passwort-Reset | Einmal-Link per Mail im URL-Fragment, nur als Hash gespeichert, beendet alle Sitzungen |
| Sitzung | Zufallstoken 256 Bit, Hash in der Datenbank, serverseitig widerrufbar, Idle- und Höchstdauer, an den Gerätetyp gebunden |
| Gemerktes Gerät | nur nach vollem zweiten Faktor, ersetzt nie das Passwort, Token rotiert, Wiederverwendung beendet alles |
| Authenticator | TOTP, Einmalnutzung je Zeitschritt, Schlüssel verschlüsselt, eigene Sperre nach 10 Fehlern |
| Cookie | `HttpOnly`, `SameSite=Strict`, `Secure` und `__Host-` hinter HTTPS |
| Angriffe von Webseiten | Herkunftsprüfung (`Origin`, `Sec-Fetch-Site`), strenge CSP, `X-Frame-Options`, HSTS hinter HTTPS |
| Daten | Trennung nach Benutzer bei jeder Abfrage, Löschung per Kaskade |
| Eingaben | Validierung aller Felder, parametrisierte SQL-Abfragen, Markdown ohne rohes HTML |
| Container | Nicht-root, read-only, ohne Capabilities, `no-new-privileges` |
| Fehler | Neutrale Meldungen, Details nur im Log |
