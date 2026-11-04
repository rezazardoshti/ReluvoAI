# Plattform-Web

Eigenständige React-/Vite-Anwendung für den Superadmin.

Vom Repository-Hauptordner:

```powershell
pnpm dev:platform
```

Lokale Adresse: http://127.0.0.1:5173

Navigation und Grundansichten sind vorhanden. Keine Anmeldung, Backend-Verbindung, Speicherung oder Fachaktionen. Die Vorschau prüft keine Rechte und darf nicht als geschützte Verwaltungsanwendung veröffentlicht werden.

`pnpm --filter @reluvoai/platform-web build` prüft Typen und erzeugt einen lokalen Build. `preview` zeigt diesen auf Port 6173. Das Original-Logo wird direkt aus assets/branding importiert und vom Build gebündelt.
