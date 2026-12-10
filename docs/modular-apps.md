# ReluvoAI als getrennte Apps

Verbindliche Richtung aus dem aktuellen Auftrag: Personal, Zeiterfassung, Projekte, Rechnungen, Dokumente und Chat sollen getrennt entwickelbar und später als Pakete anbietbar sein. Personal und Zeiterfassung bleiben Pflichtbasis. Die bestehende Architektur bleibt zunächst ein modularer NestJS-Monolith mit PostgreSQL.

## Aufbau

| App           | Frontend-Bereich   | Datenverantwortung im späteren Backend            |
| ------------- | ------------------ | ------------------------------------------------- |
| Personal      | features/staff     | Mitarbeiter und Beschäftigung                     |
| Zeiterfassung | features/time      | Arbeitszeiten und Freigaben                       |
| Projekte      | features/projects  | Projekte, Aufgaben und Zuordnungen                |
| Rechnungen    | features/invoices  | Rechnungen und deren unveränderliche Belegsichten |
| Dokumente     | features/documents | Dokumentmetadaten, Freigaben und Versionen        |
| Chat          | features/chat      | Gespräche, Teilnehmer und Nachrichten             |

Jede App hat einen eigenen Einstieg, eigene Tests und wird im Web getrennt nachgeladen. Die aktuelle Firmen-App enthält nur die technische Hülle dieser Fachbereiche; Fachfunktionen sind noch nicht fertig. Das Firmen-Dashboard ist ausschließlich nach serverseitig geprüfter Anmeldung erreichbar.

Backend-Module erhalten getrennte API-, Anwendungs-, Domain- und Infrastrukturteile. Technische Identität und Datenbankverbindungen liegen unter shared. Das Firmenmodul importiert keine Plattform-Anwendungsfälle. Plattformzugriffe sind ausdrücklich autorisierte eigene Endpunkte; Firmen- und Plattform-Cookies sind getrennt.

## Beziehungen ohne direkte Tabellenkopplung

- Mitarbeiterreferenzen kommen über veröffentlichte Personal-Schnittstellen, keine fremden Schreibzugriffe.
- Projekte können Mitarbeiter zuordnen und Zeiterfassung referenziert Projektkennungen über definierte Verträge.
- Rechnungen speichern ihre bestätigten Belegdaten als eigene historische Sicht; eine spätere Adressänderung schreibt keine Rechnung um.
- Dateispeicherung ist eine gemeinsame technische Fähigkeit. Chat-Anhänge erteilen kein pauschales Recht auf die Dokumenten-App.
- Ereignisse wie MitarbeiterArchiviert oder ProjektGeschlossen sind versionierte Verträge. Eine transaktionale Outbox wird erst mit eigenen geprüften Tabellen ergänzt.

## Pakete und Berechtigungen

Ein Paket bestimmt, welche Apps die Firma nutzen darf. Firmenrolle und konkrete Rechte bestimmen anschließend, was die Person darin tun darf. Beide Prüfungen müssen im Backend stattfinden. Eine sichtbare oder ausgeblendete Kachel ist keine Berechtigung.

Ein- und Ausschalten optionaler Apps löscht keine zugehörigen Daten. Abhängigkeiten werden ausdrücklich geprüft; optionale Pakete werden nicht heimlich zu Pflichtpaketen. Modulbuchungen, Preisversionen und Zahlungsabläufe benötigen eigene Tabellenfreigaben. In der aktuellen Hülle sind optionale Apps als in Vorbereitung gekennzeichnet; sie werden nicht als bezahlt oder freigeschaltet dargestellt.

## Spätere Microservices

Eine spätere Trennung in eigene Dienste bleibt möglich, wenn Last, Betrieb oder unabhängige Releases das erfordern. Die Modulverträge werden dafür vorbereitet. Heute schaffen zusätzliche Netzwerkdienste noch keinen Produktnutzen; sie würden insbesondere Registrierung, Firmenrechte und Transaktionen aufwendiger machen. Es wurden keine zusätzlichen Dienste, Datenbanken oder Fach-Tabellen dafür erstellt.
