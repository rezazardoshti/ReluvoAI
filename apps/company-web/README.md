# Firmen-Web

Eigenständige React-/Vite-Anwendung für Firmeninhaber und berechtigte Admins.

Vom Repository-Hauptordner:

```powershell
pnpm dev:company
```

Lokale Adresse: http://127.0.0.1:5174

Navigation und Grundansichten sind vorhanden. Keine Anmeldung, Backend-Verbindung, Speicherung oder Fachaktionen. Die Vorschau prüft keine Rechte und darf nicht als geschützte Verwaltungsanwendung veröffentlicht werden.

`pnpm --filter @reluvoai/company-web build` prüft Typen und erzeugt einen lokalen Build. `preview` zeigt diesen auf Port 6174. Das Original-Logo wird direkt aus assets/branding importiert und vom Build gebündelt.
