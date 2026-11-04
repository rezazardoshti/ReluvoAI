# Rollen und Zugangskanäle

Status: dokumentiertes Zielverhalten, noch nicht implementiert.

| Rolle      | Plattform-Web | Firmen-Web                        | Mobile        |
| ---------- | ------------- | --------------------------------- | ------------- |
| Superadmin | Ja            | Separater administrativer Zugriff | Nicht geplant |
| OWNER      | Nein          | Ja                                | Ja            |
| ADMIN      | Nein          | Nach Berechtigung                 | Ja            |
| EMPLOYEE   | Nein          | Nein                              | Ja            |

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

HR-, Zeitfreigabe- und Rechnungsrechte sind konkrete Berechtigungen, kein pauschales Adminrecht. Superadminzugriffe auf Personal und gegebenenfalls Chats benötigen nachvollziehbaren Anlass und Audit. Rechtliche und produktbezogene Ausgestaltung ist vor produktiver Nutzung zu klären.

Ein aktiver Inhaber je Firma ist eine Konzeptempfehlung und noch keine abschließend freigegebene Detailregel.
