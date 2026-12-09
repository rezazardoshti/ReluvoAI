# Urlaubsübersicht und Firmenfeiertage – Freigabeentwurf

Stand: 23.11.2026. Ausdrücklich freigegeben durch den Product Owner: „Ja, beide Leserechte freigeben und fertigstellen“.

## Bereits beauftragte Funktionen

Der Jahresanspruch kommt aus den Beschäftigungsdaten. Genehmigte Anträge und weiterhin gültige Genehmigungen mit Stornierungsanfrage zählen als Abzug, gesendete Anträge nur als Zusatzinformation.
Ohne individuell bestätigte Arbeitstage gilt die vom Product Owner ausdrücklich gewählte Basis Montag bis Freitag.
Ein Firmenadmin pflegt pro Jahr den Kalender mit dem festen Namen „Firmenfeiertage“. Keine Kontenfreischaltung ist nötig.
Vorhandene personenspezifische Kalender bleiben erhalten; die Firmenfeiertage gelten zusätzlich.
Feiertagskorrekturen und neue Entscheidungen aktualisieren die nur lesend berechnete Übersicht. Es werden keine historischen Anträge überschrieben.
Halbe Tage, Jahreswechsel und bestehende bestätigte Gutschriften werden berücksichtigt.
Unbekannte oder widersprüchliche Vertragsansprüche ergeben keinen erfundenen Resturlaub.
Nach neuester Vorgabe des Product Owners werden genehmigte Tageszahlen und Resturlaub erst nach Bestätigung der Firmenfeiertage für das Jahr angezeigt. Davor erscheinen keine Schätzwerte, sondern ein Hinweis und leere Zahlenwerte. Das Senden von Anträgen bleibt möglich.

## Vorgeschlagene Datenbankänderung

Keine neuen Tabellen, Spalten, Schlüssel, Indizes oder Löschregeln. Keine Umwandlung bestehender Datensätze.
Eine neue Migration erweitert ausschließlich den geschützten Lesezugriff.

| Bestehende Tabelle                                                                             | Änderung und Zweck                                                                                                                                                                                           | Rechte                                                                                              |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| absence_calendars                                                                              | Mitarbeiter dürfen den Firmenkalender ihrer eigenen Firma lesen, auch ohne Jahreskonto. Bestehende personenspezifische Kalenderrechte bleiben erhalten.                                                      | Nur Lesen; Pflege weiter ausschließlich Firmenadmin.                                                |
| employees, employment_contracts                                                                | Ein geschützter Lesevorgang liefert Namen und Vertragsansprüche für die Superadmin-Übersicht.                                                                                                                | Gültige Superadmin-Sitzung, ausgewählte Firma, begrenzte Suche und Seiten.                          |
| absence_requests, absence_request_days, absence_events, leave_year_accounts, absence_calendars | Derselbe Lesevorgang liefert ausschließlich die Berechnungsgrundlage: Urlaubszeiträume und Status, Tagesanteile, genehmigte Gutschriften, Arbeitswochentage, Feiertage und bestehende Überträge/Korrekturen. | Keine Schreibrechte; keine Nachrichtentexte, Ablehnungsgründe, Diagnosen oder Krankmeldungsinhalte. |

Der neue Datenbank-Lesevorgang prüft die aktive Superadmin-Sitzung selbst, ist nicht öffentlich ausführbar und liefert nur ausdrücklich aufgezählte Felder.
Die Anwendung berechnet daraus dieselben Jahreswerte wie für Mitarbeiter und Admin und gibt an die Superadmin-Oberfläche nur Namen und Jahreswerte weiter, keine einzelnen Urlaubszeiträume.
Firmenzuordnung und eigene Mitarbeiterzuordnung werden in jeder Abfrage geprüft.
Ein vorübergehender, firmengebundener Lesekontext wird nach der Abfrage auch im Fehlerfall wiederhergestellt.
Direktes Lesen privater Abwesenheitstabellen im normalen Superadmin-Kontext bleibt gesperrt.
Die bestehenden Antrags-, Entscheidungs- und Protokollrechte bleiben unverändert.
Änderungen am Firmenkalender bleiben über die bereits vorhandenen Versionsprüfung und Kalender-Ereignisse geschützt und protokolliert.

## Durchführung nach ausdrücklicher Freigabe

Vorher eine lokale Datensicherung erstellen und ihre Lesbarkeit prüfen. Danach ausschließlich die beschriebenen Leseregeln migrieren.
Prüfen: eigene und fremde Firma, fremder Mitarbeiter, ungültige/abgelaufene Sitzung, kein Schreibzugriff für Superadmin, keine privaten Texte in dessen Antwort.
Die Freigabe gilt nicht für automatische Feiertagsimporte, gesetzliche Anspruchsberechnungen oder Gehalts-/Lohnabrechnung.

## Vorbereiteter Stand und Prüfung

Die Jahresberechnung und ihre API, die Admin-/Superadmin-Oberfläche, das Feiertagsfenster sowie die getrennten aufklappbaren mobilen Bereiche sind vorbereitet.
Mitarbeiter sehen ausschließlich ihren eigenen Jahresstand; Mitarbeiterparameter anderer Personen werden ignoriert.
Die Jahreswerte werden unabhängig von Tabellenstatus, Monat und Antragsseiten aus allen zugehörigen Anträgen berechnet.
Sieben Rechenprüfungen und der bestehende Rollen-/Workflowtest mit vollständig zurückgenommenen Testdaten sind erfolgreich.
Getestet sind insbesondere Feiertage, Wochenenden, halbe Tage, Jahreswechsel, offene und abgelehnte Anträge, Stornierungsanfragen, Gutschriften, wiederholte Korrekturen und Feiertagsänderungen.
Die iOS- und Android-Version wird vom laufenden lokalen Expo-Dienst erfolgreich bereitgestellt.
Zum damaligen Vorbereitungsstand waren Leserechte und Support-Lesefunktion noch nicht angelegt. Die anschließend erteilte Freigabe und der Abschluss sind nachfolgend dokumentiert.

## Freigabe

Am 23.11.2026 hat der Product Owner beide beschriebenen Leserechte ausdrücklich freigegeben.
Migration 0026 setzt ausschließlich die bestätigten Leserechte um. Eine neue separate Firmenkalender-Leseregel lässt die bisherigen personenspezifischen Kalenderrechte unverändert.
Die Support-Lesefunktion liefert intern ausschließlich ausdrücklich ausgewählte Berechnungsfelder; die HTTP-Antwort enthält nur Mitarbeitername, interne Zuordnung und Jahreswerte.
Die Tageszahl am einzelnen Antrag verwendet dieselbe inklusive Berechnung wie die Jahresübersicht; gleiche Start-/Enddaten zählen an einem gewöhnlichen ganzen Arbeitstag als genau ein Tag.

## Abschluss

Migration 0026 ist nach ausdrücklicher Freigabe und geprüfter Sicherung angewendet.
Sicherung: .local/reluvoai-before-0026-1795454172484.dump, 10.682.312 Bytes, Inhaltsverzeichnis mit pg_restore geprüft.
Acht Berechnungsprüfungen und der Rollen-/Workflowtest sind erfolgreich; alle temporären Testdaten wurden zurückgenommen.
Der Rollenvergleich umfasst denselben Jahresstand bei Mitarbeiter, Admin und Superadmin, Kalenderlesen ohne Jahreskonto, gesperrtes Kalenderschreiben für Mitarbeiter, unsichtbare nicht zugeordnete Kalender, ungültige Sitzungen und Wiederherstellung des eingeschränkten Support-Kontexts.
Die neue Tageszahl am einzelnen Antrag ist unabhängig vom optionalen alten Tagesbuchungs-Konto und stimmt mit der Jahresberechnung überein.
Die vorhandenen zwei genehmigten Ein-Tages-Anträge ergeben in der geprüften Jahresberechnung bei 30 Tagen Vertragsanspruch zwei genehmigte Tage und 28 Tage Resturlaub.
