# ReluvoAI · Arbeitsplan

Freigegeben sind die Wochenplanung, die Veröffentlichung durch Firmenadmins und der rollenabhängige Abruf. Migration `0009-work-schedule.sql` enthält die beiden Tabellen und ihre Zugriffsschutzregeln.

Der **Arbeitsplan** wird ein eigener Bereich im Firmen-Web, in der Mobile-App und in der Firmenansicht der Superadmin-Plattform. Er verwendet die bestehenden Firmen, Mitarbeiter und Projekte. Die erste Version umfasst Wochenplanung, Veröffentlichung und den Abruf veröffentlichter Wochen.

## Wochenansicht

Das Firmen-Web zeigt eine Tabelle mit Mitarbeitern in den Zeilen und Montag bis Sonntag in den Spalten. In der Kopfzeile stehen Kalenderwoche und Jahr, der genaue Zeitraum und der Status **Entwurf** oder **Veröffentlicht**. Pfeile wechseln die Woche, die Wochenübersicht öffnet auch ältere veröffentlichte Pläne. Filter für Person und Projekt helfen bei großen Teams. In jeder Schicht stehen Uhrzeit, Projekt oder Einsatzort und geplante Pause. Am Zeilenende stehen die geplanten Nettostunden der Person.

**Beispielansicht · KW 46/2026 · 9.–15. November · Entwurf**

| Mitarbeiter | Mo 09.11.                               | Di 10.11.                               | Mi 11.11.             | Do 12.11.             | Fr 13.11.                               | Sa 14.11. | So 15.11. | Soll    |
| ----------- | --------------------------------------- | --------------------------------------- | --------------------- | --------------------- | --------------------------------------- | --------- | --------- | ------- |
| Person A    | 08:00–16:30 · Werkstatt · 30 Min. Pause | 08:00–16:30 · Werkstatt · 30 Min. Pause | Frei                  | Frei                  | 08:00–16:30 · Werkstatt · 30 Min. Pause | Frei      | Frei      | 24 Std. |
| Person B    | Frei                                    | Frei                                    | 09:00–15:00 · Empfang | 09:00–15:00 · Empfang | Frei                                    | Frei      | Frei      | 12 Std. |

Im Entwurf öffnet ein Klick auf eine Zelle die Schichtbearbeitung. Dort trägt der Firmenadmin Beginn, Ende, Pausen, Projekt oder Einsatzort und optional einen Hinweis ein. Die Prüfung zeigt Überschneidungen und unzulässige Zuordnungen an. **KW veröffentlichen** macht die gesamte geprüfte Woche in einem Schritt sichtbar.

Im Firmen-Web bleibt die vollständige veröffentlichte Wochentabelle mit dem Namen des veröffentlichenden Admins und dem Zeitpunkt verfügbar. In der Mobile-App zeigt **Arbeitsplan** dieselbe KW und ihre sieben Tage als Liste mit den eigenen Schichten. Die Superadmin-Plattform zeigt die veröffentlichten Wochen der ausgewählten Firma zur Ansicht.

## Verbindungen und Veröffentlichungsregeln

- **Personal.** Ein Entwurf kann nur aktive Mitarbeiter derselben Firma einplanen. Wird ein Mitarbeiter vor der Veröffentlichung archiviert, meldet die Prüfung seine betreffenden Schichten. Historische Schichten bleiben für die Firmenansicht erhalten.
- **Projekte.** Eine Schicht kann einem aktiven Projekt derselben Firma zugeordnet werden. Dafür muss der Mitarbeiter dem Projekt zugewiesen sein. Ein Einsatzort als Freitext ist auch für Schichten ohne Projekt möglich.
- **Zeiterfassung.** Ein veröffentlichtes Projekt kann beim Stempeln vorausgewählt werden, solange die Projektzuordnung aktiv ist. Die Planung liefert Sollstunden. Die Stempeluhr erfasst Istzeiten und tatsächliche Pausen über die vorhandenen Buchungsvorgänge.
- **Wochen und Versionen.** Gespeichert wird der Montag in der Firmenzeitzone. KW und ISO-Wochenjahr werden daraus berechnet. Schichten über Mitternacht bleiben ein Datensatz und sind an beiden Tagen erkennbar. Die Veröffentlichung prüft auch Überschneidungen mit angrenzenden veröffentlichten Wochen.
- **Änderungen.** Ein veröffentlichter Plan bleibt sichtbar, während der Firmenadmin einen Folgeentwurf bearbeitet. Erst die erneute Veröffentlichung ersetzt die sichtbare Version. Frühere veröffentlichte Versionen bleiben für das Firmenarchiv nachvollziehbar.

## Tabellen

### `work_schedule_versions`

Eine Zeile je Version eines Firmenwochenplans.

| Feld                                   | Typ               | Regel                                                            |
| -------------------------------------- | ----------------- | ---------------------------------------------------------------- |
| `id`                                   | UUID              | Primärschlüssel.                                                 |
| `company_id`                           | UUID              | Pflicht. Verweist auf die Firma.                                 |
| `week_start`                           | Datum             | Pflicht. Montag der geplanten Woche.                             |
| `timezone`                             | Text              | Pflicht. Firmenzeitzone beim Anlegen der Version.                |
| `revision`                             | Ganzzahl          | Pflicht. Aufsteigende Nummer je Firma und Woche ab 1.            |
| `state`                                | Text              | Pflicht. `draft`, `published` oder `superseded`.                 |
| `edit_version`                         | Ganzzahl          | Pflicht. Version zur Erkennung paralleler Änderungen am Entwurf. |
| `created_by_user_id`, `created_at`     | UUID, Zeitstempel | Pflicht. Wer den Entwurf angelegt hat und wann.                  |
| `published_by_user_id`, `published_at` | UUID, Zeitstempel | Für veröffentlichte oder ersetzte Versionen gemeinsam gesetzt.   |

`(company_id, week_start, revision)` ist eindeutig. Partielle eindeutige Indizes sichern je Firma und KW höchstens einen Entwurf und eine aktuell veröffentlichte Version. Ein zusammengesetzter Schlüssel aus Firma und Versions-ID verbindet die Schichten mit der passenden Firma.

### `work_schedule_shifts`

Eine Zeile je geplanter Schicht in einer Version.

| Feld                                | Typ               | Regel                                                                                                                                  |
| ----------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                                | UUID              | Primärschlüssel.                                                                                                                       |
| `company_id`, `schedule_version_id` | UUID, UUID        | Pflicht. Zusammengesetzter Verweis auf die Version derselben Firma.                                                                    |
| `employee_id`                       | UUID              | Pflicht. Verweis auf Personal derselben Firma.                                                                                         |
| `project_id`                        | UUID              | Optional. Verweis auf ein Projekt derselben Firma.                                                                                     |
| `start_at`, `end_at`                | Zeitstempel       | Pflicht. Ende liegt nach Beginn. Eingabe in Firmenzeit, Speicherung als Zeitpunkte.                                                    |
| `planned_breaks`                    | JSON-Liste        | Pflicht, standardmäßig leer. Jedes Fenster enthält Beginn und Ende. Fenster liegen innerhalb der Schicht und überschneiden sich nicht. |
| `location_label`, `note`            | Text              | Optional. Einsatzort bis 160 Zeichen und Hinweis bis 1.000 Zeichen.                                                                    |
| `updated_by_user_id`, `updated_at`  | UUID, Zeitstempel | Pflicht. Letzte Änderung am Entwurf.                                                                                                   |

Ein Index nach Firma, Version, Mitarbeiter und Schichtbeginn unterstützt die Wochenansicht. Das Backend prüft Mitarbeiter- und Projektstatus, Projektzuordnung, Sommerzeit und Überschneidungen. Beim Veröffentlichen prüft und speichert es die ganze Version in einer Transaktion. Nach der Veröffentlichung sind die Schichtdaten dieser Version festgeschrieben.

## Zugriffs- und Löschregeln

- Aktive Firmenadmins bearbeiten und veröffentlichen Entwürfe ihrer Firma. Sie lesen auch frühere Versionen derselben Firma.
- Aktive Mitarbeiter lesen ausschließlich eigene Schichten aus aktuell veröffentlichten Wochen ihrer Firma. Die API filtert Entwürfe und Schichten anderer Personen auf dem Server.
- Superadmins lesen veröffentlichte Wochen der ausgewählten Firma. Die Veröffentlichung erfolgt durch einen Firmenadmin.
- Schichten im Entwurf können Firmenadmins entfernen. Veröffentlichte Schichten bleiben im Verlauf. Verknüpfte Pläne oder Schichten erscheinen in der bestehenden Löschvorschau und sperren die endgültige Löschung betroffener Firmen, Mitarbeiter oder Projekte bis zur gesonderten Freigabe ihrer Behandlung.

## Umsetzung und Prüfung

1. Datenbankmigration, Firmenrechte und Prüfregeln für die Wochenveröffentlichung ergänzen.
2. Wochentabelle, Schichtbearbeitung und Veröffentlichungsdialog im Firmen-Web umsetzen.
3. Mobile Wochenansicht und die Firmenansicht der Plattform anbinden. Jahreswechsel, Nachtschichten, Überschneidungen, Neuveröffentlichung und Firmengrenzen mit Testkonten prüfen.
