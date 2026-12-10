# Entscheidungsregister

Stand: 03.11.2026. Struktur und erster Dokumentationsschritt wurden im Chat freigegeben. Empfehlungen im Konzept werden dadurch nicht automatisch verbindlich.

## Bestätigte Leitplanken

- Zwei React-Webanwendungen, React Native für Android/iOS, NestJS als modularer Monolith und PostgreSQL.
- Mitarbeiter ausschließlich Mobile; Inhaber und Admins zusätzlich Firmen-Web.
- Personal und Zeiterfassung als Pflichtmodule; weitere Fach-Apps optional.
- Originales ReluvoAI-Logo, Violett und Weiß.
- KI-Agenten später über dieselben berechtigten Backend-Funktionen.
- Zunächst Grundgerüst, Dokumentation und Entwicklungsumgebung.
- Jeder Umsetzungsschritt benötigt vorherige Erklärung und Zustimmung.

- Datenbanken und Tabellen werden vor Umsetzung je Tabelle fachlich und technisch zur Prüfung vorgelegt; ausdrückliche Freigabe erforderlich.

## Technische Entscheidungen

- [0001: Entwicklungs-Workspace](0001-development-workspace.md)

- [0002: Getrennte Webgrundgerüste](0002-web-shells.md)

- [0003: API-Grundgerüst](0003-api-foundation.md)

- [0004: Expo-Mobile-Grundgerüst](0004-mobile-foundation.md)

- [0005: GitHub-Prüfungen](0005-continuous-integration.md)

## Offene Entscheidungen

| ID   | Thema                                      | Zeitpunkt                               |
| ---- | ------------------------------------------ | --------------------------------------- |
| D-01 | Definition kostenpflichtiger Plätze        | Vor Abonnementmodell                    |
| D-02 | Preise, Limits und Jahrestarif             | Vor Kommerzialisierung                  |
| D-03 | Testende, Kündigung und Nachfrist          | Vor Registrierung mit Testangebot       |
| D-04 | Ein Inhaber, Übertragung, Eigenfreigabe    | Vor Firmen-/Freigabelogik               |
| D-05 | Wiederherstellung ohne Mitarbeiter-E-Mail  | Vor Aktivierungslogik                   |
| D-06 | Online-Timer und spätere Offline-Erfassung | Vor Zeiterfassung                       |
| D-07 | Aufbewahrung und sensible Adminzugriffe    | Vor betreffenden Funktionen und Betrieb |
| D-08 | Hosting, Authentifizierung und ORM         | Vor jeweils abhängiger Umsetzung        |
| D-09 | Empfehlungsbonus                           | Vor Empfehlungsfunktion                 |
| D-10 | Ausschreibungen und erster Zielmarkt       | Vor entsprechendem Fachmodul            |
| T-01 | Mobile-Tooling und Build-Verfahren         | Vor Mobile-Grundgerüst                  |
| T-02 | Workspace-Werkzeuge und konkrete Versionen | Vor Entwicklungsumgebung                |
| T-03 | Staginganbieter, Region und Verantwortung  | Vor Deployment                          |

Neue Entscheidungen erhalten eine eigene Datei mit Kontext, Alternativen, Entscheidung, Folgen und Freigabestatus.

- [0006: SaaS-Plattform und Superadmin-Zugang](0006-platform-superadmins.md)

- [0007: Firmenzugang und getrennte Fach-Apps](0007-company-onboarding.md)
