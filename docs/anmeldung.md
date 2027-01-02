# Anmeldung und Benutzerverwaltung

## Ablauf (zwei Faktoren)

1. **Passwort:** E-Mail-Adresse und Passwort eingeben. Der Server prüft das Passwort gegen den gespeicherten Hash. Im Browser wird nichts entschieden.
2. **Code:** Auf einem gemerkten Gerät entfällt dieser Schritt. Sonst fragt der Server nach dem zweiten Faktor: Wer eine Authenticator-App eingerichtet hat, gibt deren Code ein, alle anderen bekommen einen 6-stelligen Einmalcode per Mail (10 Minuten gültig). Der Code ist an den Anmeldeversuch gebunden (`challenge`), er lässt sich nur im selben Ablauf einlösen.
3. Mit richtigem Code legt der Server eine Sitzung in der Datenbank an und setzt ein Cookie mit einem zufälligen Token. In der Datenbank steht nur dessen SHA-256-Hash.
4. Jede Anfrage wird serverseitig gegen diese Sitzung geprüft. Abmelden, Passwortwechsel oder Entfernen des Benutzers beenden Sitzungen sofort.

Passwörter werden mit scrypt (N=32768, r=8, p=1, zufälliges Salz) gehasht und nie im Klartext gespeichert oder geloggt. Mindestlänge 10 Zeichen (`PASSWORD_MIN_LENGTH`), höchstens 128. Abgelehnt werden sehr häufige Passwörter, Wiederholungen und Passwörter, die den Teil der E-Mail-Adresse vor dem @ enthalten.

## Gerät merken

Beim Code kann man *Dieses Gerät merken* anhaken (vorausgewählt, auf geteilten Rechnern abwählen). Danach genügt auf diesem Browser das Passwort. Das Passwort entfällt nie.

- Die Frist beträgt 30 Tage und verlängert sich mit jeder Anmeldung (`DEVICE_TRUST_DAYS`), nach spätestens 180 Tagen ist wieder ein Code nötig (`DEVICE_TRUST_MAX_DAYS`).
- Technisch ein zweites Cookie (`HttpOnly`, `SameSite=Strict`, hinter HTTPS `__Host-`) mit Zufallstoken. In der Datenbank steht nur der Hash. Das Token wird bei jeder Anmeldung ausgetauscht.
- Taucht ein bereits ausgetauschtes Token wieder auf, werden alle gemerkten Geräte und Sitzungen des Kontos beendet und der Benutzer bekommt eine Mail. Das kann auch passieren, wenn die Antwort einer Anmeldung unterwegs verloren ging.
- Passt der Gerätetyp (Betriebssystem und Browser) nicht, ist ein Code nötig und das Merkmal wird gelöscht. Dasselbe gilt für Sitzungen: sie enden. Das trifft auch den Wechsel zur „Desktopseite“ auf dem Handy.
- Vergessen werden alle Geräte durch *Alle Geräte vergessen*, *Auf allen Geräten abmelden*, Passwortwechsel, Passwort-Reset, Wechsel des zweiten Faktors und Entfernen des Benutzers. Normales Abmelden behält das Gerät.
- Über jedes neu gemerkte Gerät geht eine Mail an den Benutzer.

## Authenticator-App

*Einstellungen → Konto → Zweiter Faktor*: Passwort bestätigen, QR-Code mit Google Authenticator, Bitwarden oder einer anderen TOTP-App scannen, ersten Code eingeben. Danach gibt es keine Codes per Mail mehr.

- Standard TOTP (RFC 6238): SHA-1, 6 Ziffern, 30 Sekunden, ein Schritt Abweichung. Jeder Code gilt nur einmal. Die Uhr des Telefons muss stimmen.
- Bei der Einrichtung gibt es 8 **Wiederherstellungscodes**, einmalig angezeigt, jeder einmal verwendbar, nur als HMAC gespeichert.
- Nach 10 falschen App-Codes ist die Anmeldung mit der App 24 Stunden gesperrt. Ein Passwort-Reset hebt das nicht auf, ein Administrator über *Entsperren* schon.
- Passwort-Reset per Mail schaltet die App **nicht** ab. Ein übernommenes Postfach allein reicht damit nicht mehr.
- Zurück auf Mail: selbst mit Passwort und Code, oder ein Administrator mit *App zurücksetzen* (bei verlorenem Telefon ohne Wiederherstellungscodes). Vorher die Identität der Person prüfen.
- Verliert der einzige Administrator Telefon und Codes, hilft nur ein Eingriff in die Datenbank (`totp_secret` in `users` leeren).
- Der Schlüssel liegt mit AES-256-GCM verschlüsselt in der Datenbank. Der Hauptschlüssel ist `SESSION_SECRET` bzw. `/data/session.secret`. Wird er geändert oder geht verloren, müssen alle die App neu einrichten.

## Sperre nach Fehlversuchen

Nach **3 falschen Eingaben** (Passwort oder Code, `MAX_LOGIN_FAILURES`) von **einer Adresse (IP)** ist dieser Zugang für diese Adresse **24 Stunden** gesperrt (`LOCK_HOURS`). Nach **20 Fehlversuchen** über alle Adressen zusammen (`MAX_ACCOUNT_FAILURES`) ist das ganze Konto gesperrt. Während der Sperre wird auch das richtige Passwort abgelehnt und kein Code verschickt. Die Meldung nennt die verbleibenden Versuche und das Ende der Sperre. Anfragen zur Passwortprüfung für dasselbe Konto arbeitet der Server nacheinander ab, damit auch gleichzeitige Versuche einzeln zählen. Code-Eingaben ohne passenden Anmeldeablauf (`challenge`) zählen nicht.

- Die Sperre steht in der Datenbank und übersteht Neustarts.
- Unbekannte Adressen werden gleich behandelt, damit niemand erkennt, ob eine Adresse existiert.
- Code-Eingaben zählen nur, wenn zuvor das Passwort stimmte und ein Code ausgelöst wurde.
- Aufheben: Ein Administrator klickt *Entsperren*, oder der Benutzer setzt über „Passwort vergessen“ ein neues Passwort.
- Auch die Passwortänderung im Konto sperrt nach 3 falschen aktuellen Passwörtern.

Wer nur die E-Mail-Adresse kennt, sperrt damit zunächst nur seine eigene IP. Das ganze Konto lässt sich erst mit Versuchen von mindestens sieben Adressen sperren. Administratoren oder der Reset per Mail heben die Sperre auf. Die IP-Erkennung setzt ein passendes `TRUST_PROXY` voraus. Sehen alle Nutzer für den Server gleich aus, wirkt die Sperre wie eine Kontosperre.

## Passwort vergessen und Reset

Auf der Anmeldeseite *Passwort vergessen* wählen. Ist die Adresse freigeschaltet, kommt ein Link (`PUBLIC_URL/reset#token=...`, 30 Minuten gültig, einmalig). Das Token steht im Fragment der Adresse, wird also nicht an den Server oder in Logs gesendet, und die Seite entfernt es sofort aus der Adresszeile. Mit dem Link legt man ein neues Passwort fest. Danach sind alle bisherigen Sitzungen beendet und eine Sperre ist aufgehoben. Die Antwort ist für bekannte und unbekannte Adressen identisch.

`PUBLIC_URL` muss auf die echte Adresse zeigen (zum Beispiel `https://plaudi.example.com`). Links werden nie aus der Anfrage gebildet, damit niemand Links auf fremde Domains erzeugen kann.

## Benutzerverwaltung (Administratoren)

*Einstellungen → Zugriff*:

- **Hinzufügen:** Die Adresse erhält automatisch eine Einladung mit Link zum Festlegen des Passworts (24 Stunden gültig).
- **Passwort zurücksetzen:** Das alte Passwort wird sofort ungültig, alle Sitzungen enden, eine Sperre wird aufgehoben und der Benutzer bekommt einen Link per Mail. Der Link wird dem Administrator zusätzlich angezeigt, falls die Mail nicht ankommt. Ein Administrator setzt nie selbst ein Passwort und kennt nie das Passwort anderer.
- **Einladung senden:** Für Benutzer ohne Passwort.
- **Entsperren**, **Rolle ändern**, **Entfernen** (löscht auch die Chats der Person). Der letzte Administrator bleibt immer erhalten.

Der erste Administrator kommt aus `ADMIN_EMAIL`. Sein Startpasswort kann einmalig über `ADMIN_PASSWORD` gesetzt werden (nur wenn noch keins existiert, danach Variable entfernen). Alternativ funktioniert „Passwort vergessen“, sobald der Mailversand läuft.

## Mail-Anbindung

`MAIL_TRANSPORT` wählt den Weg. Ohne Angabe gilt `webhook`, wenn `MAIL_WEBHOOK_URL` gesetzt ist, sonst `smtp`, wenn `SMTP_HOST` gesetzt ist, sonst `console`.

**Webhook (bestehender Mail-Dienst):** `POST MAIL_WEBHOOK_URL` mit JSON und, falls gesetzt, `Authorization: Bearer <MAIL_WEBHOOK_TOKEN>`:

```json
{ "from": "Plaudi <no-reply@example.com>", "to": "name@example.com", "subject": "Dein Plaudi-Code: 123456", "text": "...", "html": "..." }
```

Jede Antwort mit Status 2xx gilt als gesendet, Weiterleitungen werden nicht verfolgt, Zeitlimit 10 Sekunden. **SMTP:** `SMTP_HOST`, `SMTP_PORT` (587 mit STARTTLS, 465 mit TLS), `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, unverschlüsselte Verbindungen werden nicht aufgebaut. **Konsole:** schreibt Codes und Links ins Log, nur für Tests.

## Weitere Schutzmaßnahmen

| Maßnahme | Wert |
| --- | --- |
| Code | 6 Ziffern aus `crypto.randomInt`, als HMAC gespeichert, einmalig, an den Ablauf gebunden |
| Neue Codes je Adresse | alle 30 Sekunden, höchstens 5 pro Stunde |
| Anmeldeversuche je IP | 30 in 15 Minuten |
| Reset-Anfragen | je IP 10 in 15 Minuten, je Adresse 3 pro Stunde |
| Hash-Berechnungen | höchstens 4 gleichzeitig, schützt den Server vor Überlast |
| Sitzung | läuft nach 7 Tagen Inaktivität ab, höchstens 30 Tage insgesamt, gebunden an den Gerätetyp |
| Antworten | gleich für bekannte und unbekannte Adressen |
