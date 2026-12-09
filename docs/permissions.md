# Rollen und Zugangskanäle

Status: Plattform- und Firmenzugänge sind getrennt implementiert. Details: [Superadmin-Zugang](superadmin.md).

| Rolle      | Plattform-Web | Firmen-Web                 | Mobile                                     |
| ---------- | ------------- | -------------------------- | ------------------------------------------ |
| Superadmin | Ja            | Nein                       | Nein                                       |
| ADMIN      | Nein          | Ja, nach Modulberechtigung | Als Mitarbeiter mit eigenem mobilen Zugang |
| EMPLOYEE   | Nein          | Nein                       | Ja                                         |

Superadmin ist eine Plattformberechtigung, keine Firmenrolle. Firmenrollen gelten je aktiver Mitgliedschaft. Ein Benutzer kann mehreren Firmen mit unterschiedlichen Rollen angehören.

Benutzerkonto, Firmenmitgliedschaft und Mitarbeiterprofil sind getrennte Objekte. Ein reiner Verwaltungszugang benötigt kein Mitarbeiterprofil; ein Mitarbeiter kann ohne aktivierten Login verwaltet werden.

## Prüfregeln

- Aktive Identität, Firmenmitgliedschaft, konkrete Berechtigung und erforderliche Modulfreischaltung prüfen.
- Personal und Zeiterfassung sind Pflichtbasis; optionale Apps werden nicht durch eine höhere Rolle freigeschaltet.
- Firmenkontext nicht ungeprüft aus Clientdaten übernehmen.
- Separate Sitzungsbereiche für Plattform-Web, Firmen-Web und Mobile vorsehen.
- Reine EMPLOYEE-Mitgliedschaften erhalten keine Firmen-Web-Sitzung.
- Mobile-Verwaltungsfunktionen für Inhaber und Admins bleiben möglich; administrative Web-Endpunkte verlangen den passenden Sitzungsbereich.
- Sperren und Rollenwechsel müssen bestehende Sitzungen berücksichtigen.
- Kein eingebautes Mobile-Geheimnis kann ein echtes Smartphone beweisen.

## Sensible Zugriffe

Superadmins verwalten Personen und Projekte über die Plattform in der ausgewählten Firma. Die Plattform-Anmeldung ersetzt keine Firmenmitgliedschaft. Änderungen werden mit der tatsächlichen Benutzer-ID im Personal- oder Projektverlauf erfasst. Endgültige Löschungen benötigen Archivstatus, Vorschau, Bestätigung und Löschgrund. Andere Module erhalten erst mit ihrer Umsetzung eigene Zugriffsregeln.

Ein aktiver Inhaber je Firma ist eine Konzeptempfehlung und noch keine abschließend freigegebene Detailregel.
