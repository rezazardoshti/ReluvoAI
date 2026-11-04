# Freigabe vor Datenbank- und Tabellenänderungen

Status: verbindliche Zusammenarbeit, vom Product Owner am 03.11.2026 angefordert.

Es werden keine Datenbank, Tabellen, ORM-Schemata oder Migrationen ohne vorherige Vorstellung und Zustimmung erstellt oder verändert.

## Prüfumfang je Tabelle

Jeder Vorschlag erklärt konkret:

1. Welche Funktionen und Abläufe diese Tabelle unterstützt, etwa wer Daten anlegt, liest oder ändert.
2. Zweck, Abgrenzung und zuständiges Backend-Modul.
3. Felder mit verständlicher Bedeutung, Datentyp, Pflichtwert, Vorgabe und Beispielen.
4. Primärschlüssel, Eindeutigkeitsregeln und benötigte Indizes mit Begründung.
5. Beziehungen zu anderen Tabellen und Verhalten beim Archivieren oder Löschen.
6. Firmenzuordnung und Ausnahmefälle für globale Daten.
7. Lese- und Schreibrechte sowie geplante zusätzliche Datenbankregeln.
8. Gleichzeitige Änderungen, Historie und wichtige Integritätsregeln.
9. Offene Fragen, Alternativen und Auswirkungen auf bestehende Daten.

Eine verständliche Feldtabelle und bei Bedarf ein Beziehungsdiagramm unterstützen die Prüfung. Die Darstellung muss zwischen bestätigten Entscheidungen und Vorschlägen unterscheiden.

## Ablauf

Vorschlag vorlegen, Rückfragen und Änderungen einarbeiten, ausdrückliche Freigabe abwarten, Entscheidung dokumentieren und erst danach Schema und Migration umsetzen.

Die Zustimmung zu einem technischen Backend-Grundgerüst ist keine Freigabe für Tabellen. Auch Erweiterungen vorhandener Tabellen benötigen diese Prüfung.

## Aktueller Stand

Es gibt noch keine Datenbank, Fachtabellen, ORM-Modelle oder Migrationen. Diese Datei beschreibt ausschließlich das Freigabeverfahren.
