# ReluvoAI

Modulare SaaS für Personal, Zeiterfassung und betriebliche Zusammenarbeit.

## Stand

Meilenstein 1: pnpm-Workspace, zwei React-Webgrundgerüste, ein NestJS-Grundgerüst mit Healthcheck und API-Dokumentation sowie ein Expo-Mobile-Grundgerüst. Datenbank, Anmeldung und Fachmodule sind noch nicht implementiert. Der lokale Goldpreis-Prototyp ist nicht Bestandteil dieses Produkts.

## Zielarchitektur

- React / TypeScript: getrennte Webanwendungen für Superadmin und Firmen.
- React Native / TypeScript: gemeinsame Mobile-App für Android und iOS.
- NestJS: modularer Monolith; Worker aus derselben Backend-Codebasis.
- PostgreSQL: verbindliche fachliche Daten.
- Personal und Zeiterfassung sind Pflichtmodule; weitere Fach-Apps optional.
- Mitarbeiter nutzen ausschließlich Mobile; Inhaber und Admins zusätzlich Firmen-Web.
- KI-Agenten verwenden später dieselben berechtigten Backend-Anwendungsfälle.

## Struktur

| Pfad                     | Zweck                                               |
| ------------------------ | --------------------------------------------------- |
| apps/platform-web        | Superadmin-Web                                      |
| apps/company-web         | Firmen-Web                                          |
| apps/mobile              | Android und iOS                                     |
| apps/api                 | API und Modulzusammensetzung                        |
| apps/worker              | Hintergrundverarbeitung                             |
| packages/backend-modules | Fachmodule und öffentliche Modulverträge            |
| packages/api-client      | Später aus OpenAPI generierter Client               |
| packages/design-tokens   | Gemeinsame Gestaltungswerte                         |
| packages/config          | Gemeinsame Tooling-Konfiguration                    |
| assets/branding          | Markenmaterial                                      |
| docs                     | Architektur, Rechte, Entscheidungen und Entwicklung |
| infra                    | Entwicklungs- und spätere Betriebsumgebung          |

## Dokumentation

- [Architektur](docs/architecture.md)
- [Rechte und Zugangskanäle](docs/permissions.md)
- [Entwicklung](docs/development.md)
- [Meilensteine](docs/milestones.md)
- [Automatische GitHub-Prüfungen](docs/ci.md)
- [Tabellenprüfung vor Datenbankänderungen](docs/database-review.md)
- [Entscheidungen](docs/decisions/README.md)
- [Konzeptquelle](docs/concept/README.md)

## Zusammenarbeit

Jeder Umsetzungsschritt wird vorab erklärt und benötigt die Zustimmung des Product Owners. Die Freigabe dieses Dokumentationsschritts genehmigt keine vollständigen Fachmodule oder Bereitstellung.
