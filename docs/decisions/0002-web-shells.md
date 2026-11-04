# 0002: Getrennte Webgrundgerüste

Datum: 03.11.2026
Status: Web-Grundoberflächen im Chat freigegeben.

## Entscheidung

- Eigenständige React-Anwendungen für Plattform und Firmen; keine gemeinsame Sitzung oder Rechtebehauptung.
- React/React DOM 19.3.1, Vite 8.3.5 und React-Plugin 6.2.1, exakt fixiert.
- Gemeinsame CSS-Designwerte; keine neue gemeinsame Komponentenbibliothek. Die beiden kleinen Web-Shells bleiben unabhängig.
- Original-Logo aus assets/branding, ohne Bearbeitung. Grundviolett #542d86 aus dem Logo abgeleitet.
- Lokale Vorschau ausschließlich über 127.0.0.1 mit festen Ports 5173 und 5174.
- Navigation wechselt lokale Grundansichten. Fachliche Aktionen sind deaktiviert; keine erfundenen Geschäftsdatensätze oder Kennzahlen.

## Grenzen

Noch keine Anmeldung, Rollenprüfung, API-Verbindung oder Speicherung. Die Kennzeichnung als lokale Vorschau bleibt sichtbar. Mitarbeiter erhalten dadurch keinen vorgesehenen Firmen-Web-Zugang; diese Regel muss erst im Backend durchgesetzt werden.

Web-Builds und technische Prüfung ersetzen keinen Nachweis von Mandantentrennung. Mobile, API und Datenbank folgen separat.
