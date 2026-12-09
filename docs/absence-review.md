# Urlaub, Krankmeldungen und sonstige Abwesenheiten

Status: freigegeben am 23.11.2026. Stand: 23.11.2026.

## Auftrag und vorhandene Daten

Ein neuer Bereich „Abwesenheiten“ bündelt Urlaub, Krankmeldung und sonstige Abwesenheit. Mitarbeiter nutzen die mobile App; Firmenadmins bearbeiten ihre eigene Firma. Der Superadmin sieht ausschließlich eine eingeschränkte Aktivitätsansicht und erhält keine Bearbeitungs-, Genehmigungs- oder Löschfunktion für dieses Modul.

Im Vertrag existieren bereits `annual_leave_days`, Vertragsbeginn und -ende sowie Sollminuten. Vertragstage können in halben Tagen hinterlegt werden. Arbeitstage, Feiertagskalender, Urlaubsverbrauch vor Einführung der App und bestätigte Jahreskonten existieren noch nicht. Aus Sollstunden wird weder eine Fünftagewoche noch ein Urlaubsanspruch abgeleitet.

## Bedienung und Abläufe

### Mobile

- Ein Menüpunkt „Abwesenheiten“, mit den drei Bereichen „Urlaub“, „Krankmeldung“ und „Sonstige Abwesenheit“.
- Urlaub: ausgewähltes Jahr, bestätigter Anspruch, genehmigte Tage, offene Anträge und verbleibende Tage. Zeitraum auswählen, berechnete Tage vor dem Senden ansehen und beantragen. Offene Anträge können geändert oder zurückgezogen werden; bereits genehmigter Urlaub erhält eine Stornierungsanfrage an den Admin.
- Krankmeldung: Beginn, voraussichtliches Ende (falls bekannt), Erstmeldung oder Verlängerung, Nachweisstatus. Keine Diagnosefelder. Der Admin nimmt die Meldung zur Kenntnis; eine Krankmeldung wird nicht wie ein Urlaubswunsch genehmigt oder abgelehnt.
- Sonstige Abwesenheit: Zeitraum, gegebenenfalls Uhrzeiten und ein kurzer Grund; Freigabe durch den Admin. Keine automatische Belastung des Urlaubskontos und keine ungeprüfte Einstufung als bezahlte Freistellung.
- Eigene Meldungen und Statusänderungen mit Datum, Verantwortlichem und zugehöriger Begründung. Bestehende Buttons, Farben, Formulare und Meldungen mit fünf Sekunden Anzeigezeit übernehmen. Listen nach Jahr und Monat filtern, begrenzte Seitengröße verwenden.

### Admin

- Übersicht mit „Offen“, „Urlaub“, „Krankmeldungen“ und „Weitere Abwesenheiten“ sowie Personen-, Zeitraum- und Statusfilter.
- Einfache Tabelle: Mitarbeiter, Art, Zeitraum, Urlaubstage soweit zutreffend, Status und Aktion. Vollständige Angaben in einer Detailansicht.
- Urlaubsantrag genehmigen oder mit Pflichtbegründung ablehnen; zuvor aktuelles Urlaubskonto und Überschneidungen prüfen.
- Krankmeldung zur Kenntnis nehmen, Nachweisstatus bestätigen, Verlängerungen sehen und auf telefonische Meldung hin im Namen eines Mitarbeiters erfassen. Korrekturen erfordern einen Grund.
- Sonstige Abwesenheit genehmigen oder begründet ablehnen. Ob sie bezahlt ist, muss ausdrücklich durch den Admin festgelegt werden, soweit diese Information erfasst wird.
- Einmalige Einrichtung: passender Kalender, tatsächliche Arbeitstage und bestätigter Jahresanspruch. Übertrag und bereits vor der App genommene Tage bei Bedarf erfassen. Keine stillschweigende Vorgabe „Montag bis Freitag“.
- Kalender am Einsatzort mit arbeitsfreien Feiertagen bestätigen. Derselbe Kalender kann von vielen Mitarbeitern verwendet werden. Fehlende Angaben werden verständlich angezeigt; ein falscher Resturlaub wird nicht als verlässlich dargestellt.

### Superadmin

- Nur Aktivitäten, mit Firma, Referenz, Zeitpunkt, Aktion, Statuswechsel und gegebenenfalls technischem Fehlercode.
- Keine Diagnosen, Nachweise, privaten Gründe, Krankmeldungsdetails oder Bearbeitung. Private Kommentare werden nicht über die Plattform-API übertragen.
- Firmenspezifische Filter und paginierte Ansicht wie bei den anderen Aktivitätsübersichten. Keine Schreibendpunkte für die Plattform, auch wenn manuell ein API-Aufruf versucht wird.

## Fachliche Regeln

- Urlaub wird anhand bestätigter Jahreskonten, tatsächlicher Arbeitstage und des zugeordneten Kalenders berechnet. Arbeitsfreie Feiertage werden nicht zusätzlich als Urlaub gebucht.
- Der Vertrag liefert die Ausgangsinformation; anteilige Ansprüche, Vertragswechsel im Jahr, Übertrag und bereits verbrauchter Urlaub werden durch den Admin bestätigt. Die Anwendung trifft keine unbelegten arbeitsrechtlichen Annahmen.
- Offene Anträge werden getrennt von genehmigtem Urlaub ausgewiesen und für weitere Anträge reserviert. Ablehnung oder Rücknahme gibt die Reservierung frei. Ein genehmigter Antrag mit offener Stornierungsanfrage bleibt bis zur Entscheidung belastet.
- Bei einer Jahresgrenze wird jede beanspruchte Urlaubseinheit dem Datum und damit dem richtigen Jahr zugeordnet. Halbe Tage werden exakt und ohne Gleitkomma-Rundungsfehler verarbeitet.
- Übertrag wird gesondert angezeigt. Ein Verfallsdatum muss ausdrücklich bestätigt sein; es gibt keinen pauschalen automatischen Verfall am 31. März.
- Für wechselnde Arbeitstage muss der Admin den tatsächlichen Arbeitsrhythmus beziehungsweise die anrechenbaren Tage bestätigen. Ein unvollständiger oder unveröffentlichter Dienstplan ist keine zuverlässige Grundlage für einen automatischen Abzug.
- Krankheit während genehmigten Urlaubs wird als Überschneidung gekennzeichnet. Nach bestätigtem Nachweis wird eine nachvollziehbare Korrektur der betroffenen Urlaubstage möglich; keine doppelte Belastung und keine ungeprüfte automatische Gutschrift.
- Krankmeldungen sind auch möglich, wenn das Urlaubskonto noch nicht eingerichtet ist. Ein unbekanntes Ende ist für Krankheit erlaubt; spätere Verlängerung oder Ende werden protokolliert.
- Keine automatische Lohnabrechnung oder Veränderung bereits erfasster Arbeitszeiten. In der Admin-Planung werden bestätigte Abwesenheiten als Konflikthinweis berücksichtigt. Kollegen erhalten über den Teamplan keine privaten Abwesenheitsgründe.
- Ein eAU-Abruf ist eine gesonderte, berechtigte Anbindung. Die erste Umsetzung erfasst Meldung und Nachweisstatus; sie behauptet keinen bereits erfolgten Abruf. Medizinische Dokumente werden in diesem ersten Umfang nicht hochgeladen.

## Datenbankvorschlag: fünf neue Tabellen

Alle Tabellen erhalten Firmenbezug. Primärschlüssel sind UUIDs; die vollständige UUID ist die eindeutige technische Referenz. Es werden keine bestehenden Nummernkreise umdefiniert. Bestehende Tabellen und ihre Daten bleiben erhalten.

### 1. `absence_calendars` – gemeinsam verwendete Arbeits- und Feiertagskalender

| Felder                                 | Typ / Pflicht / Vorgabe            | Zweck und Regel                                                                                                          |
| -------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `id`, `company_id`                     | UUID / Pflicht                     | Primärschlüssel und Firmenzuordnung; Firmen-Fremdschlüssel.                                                              |
| `name`, `year`                         | Text, Ganzzahl / Pflicht           | Verständlicher Name und Kalenderjahr, z. B. „Einsatzort NRW 2027“. Name pro Firma und Jahr eindeutig.                    |
| `holidays`                             | JSON-Liste / Pflicht / leere Liste | Bestätigte arbeitsfreie Daten mit Bezeichnung; gültige, eindeutige Daten innerhalb des Kalenderjahrs.                    |
| `confirmed_at`, `confirmed_by_user_id` | Zeitpunkt, UUID / zunächst leer    | Admin bestätigt, dass der Kalender zum Einsatzort passt. Eine leere Feiertagsliste gilt nicht automatisch als bestätigt. |
| `version`, `created_at`, `updated_at`  | Ganzzahl, Zeitpunkte / Pflicht     | Versionsschutz, Startversion 1.                                                                                          |

Rechte: Firmenadmins pflegen ihre Kalender. Mitarbeiter erhalten nur den für ihre Berechnung notwendigen Kalender. Superadmins haben keinen fachlichen Kalender-Schreibzugriff. Index: Firma und Jahr, eindeutiger Index Firma/Jahr/Name.

### 2. `leave_year_accounts` – bestätigter Jahresanspruch je Mitarbeiter

| Felder                                                                        | Typ / Pflicht / Vorgabe              | Zweck und Regel                                                                                                                                                   |
| ----------------------------------------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `company_id`, `employee_id`, `year`                                     | UUIDs, Ganzzahl / Pflicht            | Ein Konto je Firma, Mitarbeiter und Jahr; zusammengesetzter Mitarbeiter-Fremdschlüssel verhindert fremde Firmenzuordnungen.                                       |
| `calendar_id`                                                                 | UUID / vor Bestätigung erforderlich  | Kalender derselben Firma und desselben Jahres.                                                                                                                    |
| `working_weekdays`                                                            | Liste ISO-Wochentage / zunächst leer | Tatsächliche Arbeitstage; eindeutige Werte 1 bis 7. Keine stillschweigende Fünftagewoche. Bei wechselnden Tagen ist eine ausdrückliche Tagesprüfung erforderlich. |
| `entitlement_days`, `carryover_days`, `opening_used_days`, `adjustment_days`  | Exakte Dezimalwerte in 0,5-Schritten | Bestätigter Anspruch, Übertrag, Verbrauch vor der App und begründete Korrekturen. Kein Zurücksetzen durch Änderungen am Vertrag.                                  |
| `carryover_until`                                                             | Datum / optional                     | Ausdrücklich bestätigtes Verfallsdatum eines Übertrags.                                                                                                           |
| `contract_snapshot`                                                           | JSON / Pflicht                       | Referenzen, Versionen, Gültigkeit und Urlaubstage der zugrunde liegenden Verträge; nicht die gesamten Personaldaten.                                              |
| `confirmed_at`, `confirmed_by_user_id`, `version`, `created_at`, `updated_at` | Zeitpunkte, UUID, Ganzzahl           | Vor Buchungen bestätigtes Konto; Änderungen mit Versionsprüfung und Begründung.                                                                                   |

Rechte: Admin richtet Konten ein und korrigiert sie nachvollziehbar. Mitarbeiter sehen ausschließlich ihr eigenes Konto und können es nicht selbst ändern. Superadmins sehen nur bereinigte Aktivitäten. Index: eindeutig Firma/Mitarbeiter/Jahr; Kalenderschlüssel mit Firmenbezug. Anträge, genehmigte Tage und Rest werden serverseitig aus den Daten berechnet, nicht vom Client übernommen.

### 3. `absence_requests` – Antrag oder Meldung

| Felder                                                             | Typ / Pflicht / Vorgabe              | Zweck und Regel                                                                                                                  |
| ------------------------------------------------------------------ | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `company_id`, `employee_id`                                  | UUID / Pflicht                       | Eindeutige Referenz, Firma und Mitarbeiter. Zusammengesetzter Mitarbeiter-Fremdschlüssel.                                        |
| `kind`                                                             | begrenzter Text / Pflicht            | Urlaub, Krankheit oder sonstige Abwesenheit.                                                                                     |
| `start_date`, `end_date`                                           | Datum / Beginn Pflicht               | Einschließlich der ausgewählten Tage; Ende vor Beginn unzulässig. Nur bei Krankheit darf das Ende zunächst unbekannt bleiben.    |
| `start_time`, `end_time`, `timezone`                               | Uhrzeiten optional, Zeitzone Pflicht | Stundenweise sonstige Abwesenheit; bei Verwendung gültiger Zeitraum und eindeutige Firmenzeitzone. Urlaub wird in Tagen geführt. |
| `status`                                                           | begrenzter Text / Pflicht            | Je Typ kontrollierte Zustände: offen, genehmigt, abgelehnt, gemeldet, zur Kenntnis genommen, Stornierung angefragt, storniert.   |
| `note`, `decision_reason`                                          | Text / optional bzw. bedingt Pflicht | Eigene Nachricht und Admin-Begründung. Ablehnung oder Korrektur erfordert einen Grund; keine Diagnosefelder.                     |
| `proof_status`, `proof_confirmed_at`, `proof_confirmed_by_user_id` | begrenzter Text, Zeitpunkt, UUID     | Krankheitsnachweis: ausstehend, bestätigt oder nicht erforderlich; Bestätigung ausschließlich durch berechtigten Admin.          |
| `created_by_user_id`, `decided_by_user_id`, `decided_at`           | UUIDs, Zeitpunkt                     | Mitarbeiter oder erfassender Admin sowie verantwortlicher Entscheider.                                                           |
| `request_id`, `version`, `created_at`, `updated_at`                | UUID, Ganzzahl, Zeitpunkte / Pflicht | Eindeutige Sendeanfrage je Firma und Akteur; Schutz vor Doppelbuchungen und gleichzeitigen Änderungen.                           |

Rechte: Mitarbeiter legen eigene Meldungen an und verwenden nur erlaubte Statusübergänge. Admin bearbeitet ausschließlich die eigene Firma. Superadmin erhält keinen direkten Lese- oder Schreibzugriff auf diese Inhalte. Indizes: Firma/Mitarbeiter/Zeitraum sowie Firma/Status/Erstellungsdatum; eindeutige Firmen-/Akteur-/Sende-ID.

### 4. `absence_request_days` – tatsächlich beantragte Urlaubstage

| Felder                                           | Typ / Pflicht                       | Zweck und Regel                                                               |
| ------------------------------------------------ | ----------------------------------- | ----------------------------------------------------------------------------- |
| `company_id`, `request_id`, `employee_id`, `day` | UUIDs, Datum / Pflicht              | Tag gehört zu einem Antrag und Mitarbeiter derselben Firma.                   |
| `year_account_id`                                | UUID / Pflicht                      | Bestätigtes Jahreskonto passend zum Datum und Mitarbeiter.                    |
| `part`, `units`                                  | begrenzter Text, Ganzzahl / Pflicht | Ganzer Tag: 2 Einheiten; halber Tag: 1 Einheit, mit ausgewählter Tageshälfte. |
| `calculation_snapshot`                           | JSON / Pflicht                      | Zugrunde liegende Kalender-/Kontoversion und bestätigte Berechnungsgrundlage. |

Primär-/Eindeutigkeitsschlüssel: Firma/Antrag/Datum; gültige Teilwerte und Summen. Überlappende offene oder genehmigte Urlaubseinheiten werden für denselben Mitarbeiter innerhalb einer Transaktion verhindert. Index: Firma/Mitarbeiter/Datum und Jahreskonto. Tabelle wird ausschließlich vom Backend gepflegt; keine freien Buchungen durch den Client. Krankheit und sonstige Abwesenheit belasten diese Urlaubstage nicht.

### 5. `absence_events` – nachvollziehbare Änderungen und Support-Aktivitäten

| Felder                                               | Typ / Pflicht                                            | Zweck und Regel                                                                                                       |
| ---------------------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `id`, `company_id`, `employee_id`                    | UUID / Pflicht, Mitarbeiter bei Kalenderereignissen leer | Eindeutiges Ereignis mit Firmenbezug.                                                                                 |
| `request_id`, `year_account_id`, `calendar_id`       | UUID / je Ereignis genau ein Ziel                        | Firmengebundene Referenz auf Antrag, Konto oder Kalender.                                                             |
| `actor_user_id`, `action`, `created_at`              | UUID, begrenzter Text, Zeitpunkt / Pflicht               | Wer hat wann was getan?                                                                                               |
| `previous_status`, `new_status`, `reference_version` | begrenzter Text, Ganzzahl / je Aktion                    | Nachvollziehbarer Status- oder Versionswechsel.                                                                       |
| `private_reason`, `private_changes`                  | Text, begrenztes JSON / optional                         | Fachliche Begründung und zulässige Änderungen für Firma bzw. betroffenen Mitarbeiter. Keine Diagnosen oder Dokumente. |
| `technical_code`                                     | begrenzter Text / optional                               | Für Support geeignete technische Referenz ohne Inhalt einer Krankmeldung.                                             |

Anhängen erlaubt, bestehende Ereignisse nicht nachträglich verändern. Mitarbeiter lesen nur die zu ihren eigenen Vorgängen gehörenden Ereignisse; Firmenadmins nur ihre Firma. Der Superadmin erhält ausschließlich eine gesicherte Projektion auf Firma, Referenz, Aktion, Zeitpunkt, Statuswechsel und technischen Code. Direkter Plattformzugriff auf private Spalten ist durch Datenbankrechte und kontrollierte Lesefunktion gesperrt. Indizes: Firma/Zeitpunkt und Firma/Mitarbeiter/Zeitpunkt; paginierte Abfragen.

## Beziehungen, Rechte und Integrität

- Fremdschlüssel enthalten die Firma, damit Anträge, Kalender, Konten, Personal und Ereignisse niemals zwischen Firmen vermischt werden.
- Konten und Anträge werden archiviert beziehungsweise storniert, nicht aus dem normalen Modul entfernt. Historie und Berechnungsgrundlagen bleiben erhalten. Firmen-/Personallöschvorschauen müssen diese neuen Abhängigkeiten korrekt ausweisen und bisherige separate Löschabläufe dürfen sie nicht unbeachtet umgehen.
- Die Migration ergänzt die fünf Tabellen, erforderliche Indizes, Zeilenrechte, Validierungs-/Schutzfunktionen und die ausdrücklich geschützte Support-Lesefunktion. Sie ändert keine vorhandenen Urlaubs- oder Arbeitszeitwerte und keine bestehenden Firmenzuordnungen.
- Bestehende Arbeitsverträge werden gelesen, nicht ungefragt geändert. Ein fehlender Urlaubswert bleibt fehlend und wird nicht als null Tage interpretiert.
- Mitarbeiter- und Admin-Sitzungen werden vor jeder Aktion geprüft. Plattform-Schreibzugriffe werden im Backend und in der Datenbank abgewiesen.
- Genehmigung, Reservierung, Kontoänderung und Ereignisprotokoll erfolgen zusammen in Transaktionen. Sperren pro Firma/Mitarbeiter/Jahr und Versionsvergleiche verhindern doppelte Genehmigungen und Überschreitung eines inzwischen geänderten Restkontos.
- Wiederholte Sendeanfragen erzeugen keine doppelten Anträge. Datenbank-Grenzen prüfen Datumsbereiche, halbe Tage und erlaubte Statusübergänge zusätzlich zur Oberfläche.
- Vor Anwendung der Migration vollständige Datenbanksicherung erstellen und prüfen. Testdaten nur isoliert beziehungsweise vollständig zurückgerollt verwenden; keine echten Nachrichten oder E-Mails versenden.

## Geplante Schnittstellen und Prüfungen

- Mobile: eigene Übersicht, bestätigte Konten, Antrag/Meldung einreichen, zulässige Änderung, Rücknahme, Stornierungsanfrage und eigene Ereignisse.
- Company: Übersicht, Detail, Genehmigung/Ablehnung, Kenntnisnahme, Vertretungserfassung, Kalender-/Kontoeinrichtung und geschützte Historie.
- Platform: ausschließlich lesbare, bereinigte Aktivitäten; keine Fachdetails, Nachweisdateien oder Schreiboperationen.
- Prüfungen: Firmen- und Mitarbeiterschutz, Plattform-Read-only, Restkonto bei parallelen Anträgen, Feiertage/Teilzeit/halbe Tage, Jahreswechsel, historische Anfangsstände, Ablehnung/Rücknahme, Verlängerungen, Krankheit während Urlaub, Pflichtbegründungen, Versionskonflikte, Wiederholungen und vollständiges Rollback bei Fehlern. Anschließend Builds der Weboberflächen und Prüfung beider mobilen Plattformen.

## Fachliche Quellen

- [§ 5 Entgeltfortzahlungsgesetz](https://www.gesetze-im-internet.de/entgfg/__5.html): Mitteilung der Arbeitsunfähigkeit und voraussichtlichen Dauer; Nachweisregelungen.
- [§ 9 Bundesurlaubsgesetz](https://www.gesetze-im-internet.de/burlg/__9.html): nachgewiesene Krankheit während Urlaub.
- [GKV-Datenaustausch: eAU](https://www.gkv-datenaustausch.de/arbeitgeber/eau/eau.jsp): gesondertes berechtigtes Abrufverfahren.

## Erteilte Freigabe und Umsetzung

Freigabe wird für diesen Funktionsumfang und die fünf beschriebenen Tabellen einschließlich der geschützten Zugriffe, Transaktionsregeln, Indizes und notwendigen Anzeige neuer Abhängigkeiten in vorhandenen Löschvorschauen angefragt. Der Product Owner hat die Erweiterung am 23.11.2026 ausdrücklich freigegeben und die Aufnahme ins Dashboard und ins Handy-Menü verlangt. Migrationen 0024 und 0025 setzen die fünf Tabellen und ihre Schutzregeln um. Vorherige Sicherung: .local/reluvoai-before-0024-1795429715233.dump (Inhaltsverzeichnis geprüft).

## Technisch geprüft

- Backend-, Firmen-Web- und Plattform-Web-Build sowie mobile Typprüfung erfolgreich.
- Mobile Exporte für iOS und Android erfolgreich; keine physische Gerätebedienung behauptet.
- Rollen-/Datenbanktest mit reluvo_app: Feiertage, Wochenende, halbe Tage, wechselnde Arbeitstage, Jahresgrenze, Kontogrenze, Genehmigung, Ablehnung, Stornierung, telefonische Admin-Erfassung mit nachträglicher Mitarbeiterkorrektur, unbekanntes Krankheitsende, Verlängerung, Nachweis, Gutschrift/Rücknahme und Schutz vor veralteter Kalenderbasis geprüft.
- Direkte Mitarbeiter-Genehmigung und private Plattform-Lesezugriffe abgewiesen. Die Support-Projektion überträgt keine privaten Felder. Firmen- und Personal-Löschvorschauen kennen die neuen Abhängigkeiten.
- Alle fachlichen Testdaten wurden zurückgerollt. Keine echten Meldungen oder E-Mails versendet.

Für den ersten Urlaubsantrag bestätigt der Firmenadmin unter Abwesenheiten → Urlaubskonten und Feiertage einrichten den Kalender und das Mitarbeiter-Jahreskonto. Krankmeldungen und sonstige Abwesenheiten funktionieren schon vor der Urlaubskonto-Einrichtung. Ein eAU-Datenabruf ist nicht enthalten.

## Vereinfachter Antragsablauf – 23.11.2026

Auf Nutzerwunsch benötigen Urlaubsanträge keine Jahresfreischaltung, Kalenderbestätigung oder Tagesvorschau.
Mitarbeiter wählen den Zeitraum und senden direkt. Der Firmenadmin entscheidet: Gesendet (pending), Genehmigt (approved), Abgelehnt (rejected).
Krankmeldungen und bestehende Rücknahme-/Stornierungsvorgänge behalten ihre fachlich passenden Status.
Der Superadmin sieht weiterhin ausschließlich bereinigte Aktivitäten und kann keine Entscheidungen treffen.
Technische IDs und Referenzen werden in keiner der drei Ansichten angezeigt; intern bleiben Zuordnungen und Ereignisse erhalten.

Keine Schema- oder Migrationsänderung: Der Antrag speichert Firma, Mitarbeiter, Zeitraum, Status und Entscheidung bereits unabhängig von einem Urlaubskonto.
Tagesanteile stehen strukturiert im privaten Antragsereignis. Konten, Feiertage und variable Arbeitstage sind keine Voraussetzung.
Nur wenn die vorhandene Kontenbasis eine verlässliche Berechnung zulässt, werden zusätzliche Tagesbuchungen erzeugt. Andernfalls bleibt die Tagesmenge unbekannt (API null, Ereignis accounting=period_only), statt Arbeitstage oder Anspruch zu erfinden.
Die reguläre Oberfläche zeigt deshalb keine vermeintlich vollständigen Resturlaubssummen. Im Admin sind Vertragsansprüche als Zusatzinformation verfügbar.
Doppelte/überschneidende Anträge werden unabhängig von Tagesbuchungen geprüft; ergänzende halbe Tage bleiben möglich.
Bei Genehmigung werden optionale Tagesbuchungen mit dem aktuellen Stand neu ermittelt und ihre vorherigen Werte protokolliert.
Die Kalender-/Konten-Endpunkte bleiben für bestehende Daten erhalten, ihre Einrichtung ist aus dem normalen Ablauf entfernt.
Technische Fehler werden nicht als fehlende Einrichtung behandelt. Alle Entscheidungen und Änderungen bleiben mandantengebunden und versioniert protokolliert.

### Wiederholte Korrekturen und mobile Dialoge

Firmenadmins dürfen gesendete, genehmigte und abgelehnte Anträge wiederholt korrigieren; eine Korrektur behält die bestehende Entscheidung.
Genehmigen und Ablehnen sind explizite, versionierte Entscheidungen, auch zur Korrektur einer früheren Entscheidung.
Mitarbeiter dürfen weiterhin eigene gesendete Anträge mehrfach bearbeiten, aber keine bereits entschiedenen Anträge eigenmächtig ändern.
Vorhandene Krankheit-/Urlaubsgutschriften schützen zugehörige Vorgänge vor Korrekturen, die diese Verknüpfungen entfernen würden.
Tabellen zeigen Mitarbeiter-Nachricht und Firmenbegründung getrennt; keine überschreibt die andere.
Die mobile Übersicht verwendet kompakte anklickbare Einträge mit Status und Firmenantwort; Details, Formular und Filter öffnen in einem zentralen Fenster.
Keine Änderungen am Datenbankschema oder bestehenden Migrationen.
