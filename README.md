# ReluvoAI

Modulare SaaS für Personal, Zeiterfassung und betriebliche Zusammenarbeit.

## Stand

Der pnpm-Workspace, beide React-Webanwendungen, NestJS mit Healthcheck/OpenAPI und die Expo-Mobile-Basis sind eingerichtet. Die SaaS-Plattform enthält eine lokal geprüfte Superadmin-Anmeldung und Verwaltung mit PostgreSQL, Einladungen und Aktivitätsprotokoll. Firmen-Web und Mobile bleiben Grundgerüste; Firmenregistrierung und Fachmodule folgen separat. Der lokale Goldpreis-Prototyp ist nicht Bestandteil dieses Produkts.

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

## SaaS-Plattform

Anmeldung und Superadminverwaltung: [Einrichtung und Sicherheitsregeln](docs/superadmin.md).

Firmenregistrierung, lokale Bestätigung und Firmenanmeldung sind angebunden. Öffentliche Startseite unter /, geschützter Firmenbereich unter /app. [Freigegebene Felder und Tabellen](docs/company-registration-review.md).

Firmenzugang: [Öffentliche Seiten, Registrierung, Anmeldung und Plattformanbindung](docs/company-onboarding.md). [Getrennt entwickelbare Fach-Apps](docs/modular-apps.md).
