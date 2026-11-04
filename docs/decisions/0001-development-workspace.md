# 0001: Entwicklungs-Workspace

Datum: 03.11.2026
Status: Umsetzung des Workspace-Schritts im Chat freigegeben.

## Entscheidung

- pnpm 10.33.0 verwaltet `apps/*` und `packages/*`.
- Root und Konfigurationspaket sind privat; es ist keine Veröffentlichung vorgesehen.
- TypeScript 5.9.3 und Prettier 3.9.10 werden exakt fixiert; die Lockdatei sichert den aufgelösten Stand.
- TypeScript 5.9.3 wird bewusst als konservative Werkzeugbasis verwendet. Die Wahl wird vor den Anwendungsgerüsten gegen deren Anforderungen geprüft; sie ist keine Behauptung über die neueste TypeScript-Version.
- Gemeinsame TypeScript-Regeln bleiben unabhängig von Web-, Mobile- und Backend-Modulsystemen.
- Die vorhandene Node.js-Version 22.14.0 bleibt für diesen Schritt unverändert. Unterstützter Bereich dieses Workspace: Node 22 ab 22.14.0 oder Node 24.
- Node 24 LTS bleibt die Empfehlung für die spätere vereinheitlichte Umgebung. Eine systemweite Installation und ein exakter Patchstand sind noch nicht freigegeben.

## Folgen

Eine zentrale Formatierung und Paketverwaltung sind vorbereitet. Die Typprüfung erfasst aktuell nur die vorhandenen JavaScript-Formatierungskonfigurationen, keinen noch nicht vorhandenen Anwendungscode. Es gibt noch keinen Build und keine laufende Anwendung.

ORM, Authentifizierung, Mobile-Tooling, Docker-Betriebsbereitschaft und Hosting werden separat entschieden. Expo ist bisher eine Empfehlung.
