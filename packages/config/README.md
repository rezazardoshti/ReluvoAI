# Gemeinsame Konfiguration

Dieses private Workspace-Paket enthält die gemeinsame TypeScript-Basis und die Prettier-Konfiguration.

- TypeScript-Basis: `@reluvoai/config/tsconfig.base.json`
- Formatierung: `@reluvoai/config/prettier`
- `pnpm --filter @reluvoai/config typecheck` prüft die tatsächlich vorhandenen Formatierungskonfigurationen.

Die Basis aktiviert strenge Typprüfung ohne Ausgabe von Build-Dateien. Modulauflösung, JSX, DOM-/Node-Typen und Build-Ausgabe werden erst passend zur jeweiligen Anwendung ergänzt. Die Basis erzwingt daher keine Web-Einstellungen für Backend oder Mobile.

Neue Anwendungen tragen `@reluvoai/config` mit `workspace:*` als Entwicklungsabhängigkeit ein und verwenden eigene TypeScript-Konfigurationen. Aktuell existiert nur dieses Workspace-Paket; die anderen Ordner bleiben dokumentierte Platzhalter.
