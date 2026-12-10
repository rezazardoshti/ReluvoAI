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

Die fünf Plattformtabellen users, platform_admins, platform_sessions, platform_admin_invitations und platform_audit_events wurden nach Vorstellung ausdrücklich freigegeben. Die Migration steht in apps/api/db/0001-platform.sql. Details: [Superadmin-Zugang](superadmin.md). Weitere Tabellen und Änderungen benötigen weiterhin die vorherige Prüfung.

Am 05.11.2026 zusätzlich ausdrücklich freigegeben: drei neue users-Spalten sowie companies, company_memberships, company_sessions, company_email_verifications, referral_codes und company_referrals gemäß [Tabellenentwurf](company-registration-review.md). Keine Freigabe für Bonusbuchungen, Paketpreise oder vollständige Fachmodule.

Am 06.11.2026 ist außerdem Personal-Schritt 1 nach Vorstellung und Zustimmung umgesetzt: Anpassungen an users, companies und company_memberships sowie employee_number_counters, employees, employment_contracts, employee_credentials, employee_mobile_sessions, company_staff_permissions und employee_audit_events gemäß [freigegebenem Personalentwurf](employee-app-review.md). Migration 0003 wurde lokal angewendet. Zeit-/Projektbuchungen, Urlaub und manuelle Lohnunterlagen benötigen vor ihren Tabellenänderungen eine eigene Freigabe.

Am 07.11.2026 wurde nach Vorstellung der Auswirkungen die Umsetzung der endgültigen Firmenlöschung beauftragt. Migration 0004 ergänzt den geschützten Löschvorgang über die bestehenden Tabellen. Die [Tabellenübersicht zum Löschablauf](company-deletion-review.md) dokumentiert Umfang und Rechte.

Nach Vorstellung der Bildtabellen wurde die Umsetzung von `company_logos` und `employee_profile_photos` beauftragt. Migration 0005 ergänzt die [freigegebene Bildspeicherung](company-images-review.md) und bindet beide Tabellen in die geschützte Firmenlöschung ein.

Die vier Projekttabellen und die Löschregeln für archivierte Projekte und Mitarbeiter wurden nach Vorstellung freigegeben. Migration 0006 implementiert die [Projektverwaltung und das Archiv](projects-review.md), einschließlich der Projektdaten in der Firmenlöschvorschau.

Migration 0007 setzt das freigegebene [Datenmodell für die Zeiterfassung](time-tracking-review.md) um. Zeitbuchungen schützen verknüpfte Firmen, Projekte und Mitarbeiter vor endgültiger Löschung. Standortpunkte haben eine getrennte Aufbewahrungsfrist.

Migration 0008 setzt den freigegebenen [Dokumentenaustausch mit Archiv und geschützter Löschung](documents-review.md) um. Verknüpfte Sendungen erscheinen in der Firmen- und Personallöschvorschau.

Migration 0009 setzt den freigegebenen [Arbeitsplan mit Wochenentwürfen, Veröffentlichungen und Schichten](work-schedule-review.md) um. Verknüpfte Pläne und Schichten erscheinen in der Löschvorschau.

Am 24.11.2026 wurden die zehn Finanz-Tabellen und der geschützte technische Support ausdrücklich nach dem [Finanzentwurf](finance-review.md) freigegeben. Migrationen 0031 und 0032 setzen Datenhaltung, Firmengrenzen, Entwürfe, geschützte Dateiablage und die erweiterte Firmenlöschvorschau um. Finalisierung, Zahlungsabläufe und automatische Erkennung sind noch gesperrt; Gehalt/Kasse und analytische Leseschichten benötigen eigene konkrete Entwürfe und Freigaben.

Am 24.11.2026 wurde die konkrete Freischaltung 0033 nach eigener Frage ausdrücklich genehmigt und mit Sicherung angewendet. Die technische Korrektur 0034 der Zahlungszuordnung wurde anschließend ebenfalls ausdrücklich genehmigt und nach erneuter Sicherung angewendet. Die vorhandenen zehn Finanz-Tabellen unterstützen jetzt bestätigte Einkaufsbelege, Rechnungsnummern, geprüfte PDF/XML-Ausgabe, Zahlungszuordnung/Storno und lokal erkannte, ausdrücklich bestätigte Vorschläge. Keine zusätzlichen Mitarbeiter- oder Plattform-Inhaltsrechte. Aktueller Umfang und Grenzen stehen in [finance-review.md](finance-review.md); die Korrektur ist in [finance-allocation-fix-review.md](finance-allocation-fix-review.md) dokumentiert.
