# Projektzugriff: alle Mitarbeiter oder Auswahl

Status: konkrete Tabellenfreigabe am 14.11.2026 ausdrücklich erteilt.

## projects

Neues Feld `all_employees_allowed`, Boolean, nicht NULL. Neue Projekte erhalten standardmäßig true. Bestehende Projekte erhalten false und behalten ihre bestehenden Zuordnungen. Keine neuen Tabellen, Fremdschlüssel oder zusätzlichen Indizes erforderlich. Projekt-ID, Firma, Status, Termine und archivierte Daten bleiben unverändert.

Firmenadmins bearbeiten das Feld ausschließlich für ihre Firma; berechtigte Superadmins über die vorhandene Firmenverwaltung. Mitarbeiter können es nicht ändern. Änderungen verwenden die bestehende Versionsprüfung und den Projekt-Änderungsverlauf.

## Berechtigungen

Bei true dürfen alle aktiven Mitarbeiter derselben Firma das aktive Projekt für Zeiterfassung und Arbeitsplanung verwenden. Neue Mitarbeiter sind automatisch eingeschlossen. Bei false ist eine aktive Zuordnung in project_assignments notwendig. Ohne Zuordnung gibt es keinen Zugriff. Der Modus gewährt keine Verwaltungsrechte. Gespeicherte Zuordnungen bleiben beim Umschalten erhalten und gelten wieder, sobald der Zugriff eingeschränkt wird.

## Durchsetzung

Gemeinsame Admin-/Superadmin-Projektansicht: Checkbox und erklärender Text, individuelle Zuordnung nur im eingeschränkten Modus. Mobile: vorhandene Projektauswahl erhält ausschließlich zugelassene Projekte. API: Prüfung für Zeitstart und Projektwechsel sowie Schichterstellung, Veröffentlichung und Einstempeln. Datenbank: mobile Lese-Regel für projects berücksichtigt den Modus und beschränkt auf dieselbe Firma. Inaktive, deaktivierte und fremde Profile erhalten keinen neuen Zugriff. Bereits erfasste Zeiten bleiben erhalten; das Beenden einer laufenden Zeitbuchung darf durch späteren Berechtigungsentzug nicht verhindert werden.

## Einführung und Prüfung

Vorher geprüfte Datenbanksicherung. Bestehende Projekte, Zuordnungen und Zeitbuchungen werden nicht gelöscht oder global freigegeben. Tests: Standard bei Neuanlage; Umschalten und Versionskonflikte; eingeschränkt ohne Zuordnung; zugeordnet und nicht zugeordnet; fremde Firma; deaktivierter Mitarbeiter; aktive und archivierte Projekte; Arbeitsplan; laufende Buchung nach Zugriffsentzug. Umsetzung mit Migration 0018 nach ausdrücklicher Tabellenfreigabe.
