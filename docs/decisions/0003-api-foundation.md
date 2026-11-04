# 0003: Technisches API-Grundgerüst

Datum: 03.11.2026
Status: Grundgerüst im Chat freigegeben; keine Freigabe für Datenbank oder Tabellen.

## Entscheidung

- NestJS 12.3.2 als modularer Monolith, zunächst mit technischer Health-Komponente.
- ESM und NodeNext; TypeScript erzeugt die von Nest benötigten Decorator-Metadaten.
- TypeScript 5.9.3 für Builds und tsc-watch 7.2.1 für den Entwicklungsstart. Damit bleibt die vorhandene Node.js-Version unverändert; NestJS-CLI und Generatoren sind nicht erforderlich.
- @nestjs/config 12.0.1 für validierte Umgebungseinstellungen.
- @nestjs/swagger 12.1.0 für den Vertrag vorhandener Endpunkte.
- Standard nur 127.0.0.1:3000. Fachliche Routen erhalten den Präfix /v1.
- GET /v1/health ist ausschließlich ein Liveness-Check. Er prüft keine Datenbank oder externen Dienste.
- /docs und /openapi.json sind lokal standardmäßig aktiv und im Produktionsmodus immer deaktiviert.
- Node-Test-Runner für Konfigurations- und HTTP-Integrationstests.

## Grenzen und Folgen

Noch keine Anmeldung, Geschäftslogik, Datenbanktreiber, ORM-Modelle oder Migrationen. Produktive Betriebsbereitschaft und Mandantentrennung sind nicht nachgewiesen. Die Webgrundgerüste werden in diesem Schritt nicht mit der API verbunden.

Vor jeder Datenbank- oder Tabellenänderung ist die Prüfung gemäß [database-review.md](../database-review.md) verpflichtend. Je Tabelle werden zuerst die unterstützten Funktionen, Felder, Beziehungen, Rechte und Integritätsregeln abgestimmt.

## Grundlagen

- [NestJS: Erste Schritte](https://docs.nestjs.com/first-steps)
- [NestJS: Konfiguration](https://docs.nestjs.com/techniques/configuration)
- [NestJS: OpenAPI](https://docs.nestjs.com/openapi/introduction)
