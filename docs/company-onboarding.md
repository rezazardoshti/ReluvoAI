# Firmenregistrierung, Anmeldung und Plattformanbindung

Die sechs Firmen-/Empfehlungstabellen und die Erweiterung von users sind durch den Product Owner am 05.11.2026 ausdrücklich freigegeben. Die Umsetzung verwendet Migration 0002-companies.sql. Preise, Bonusbuchungen, Mitarbeiter-, Projekt-, Rechnungs-, Dokumenten- und Chat-Fachtabellen sind nicht Teil dieser Freigabe.

## Oberflächen

- Firmen-Web /: öffentliche Startseite ohne Dashboard oder Firmendaten.
- /registrieren: Pflichtfelder mit Stern, Prüfung im Browser und erneut im Backend. Neue Identität oder authentifiziertes Bestandskonto.
- /bestaetigen: einmaligen Link ausdrücklich bestätigen; keine Aktivierung durch bloßen GET-Aufruf.
- /anmelden: separater Firmenzugang für Inhaber und Admins.
- /app: geschützter Firmenbereich mit Firmenauswahl und eigenständigen App-Einstiegen. Jede ausgewählte Firma wird erneut im Backend geprüft.
- Plattform-Web: Bereich Firmen mit realen Registrierungen, Sperren/Entsperren und Empfehlungscodes.

Die bisherige ungeschützte Firmen-Dashboard-Vorschau ist nicht mehr die Startseite. Der alte Quelltext bleibt vorerst als nicht eingebundene Referenz erhalten.

## Lokaler Ablauf

1. PostgreSQL starten: pnpm db:up:windows auf dem vorhandenen Windows-Rechner oder alternativ pnpm db:up für Docker.
2. pnpm db:migrate wendet die freigegebenen Migrationen atomar an, prüft deren Versionsfingerabdrücke und erhält vorhandene Superadminkonten.
3. API und beide Webanwendungen starten: pnpm dev:api, pnpm dev:platform und pnpm dev:company.
4. Firma über http://127.0.0.1:5174 registrieren. Pflichtfelder müssen ausgefüllt sein; Rolle und Freigabestatus werden ausschließlich im Backend gesetzt.
5. Der lokale Bestätigungslink wird einmal angezeigt, ist 24 Stunden gültig und verbraucht sich bei Bestätigung. Danach Firmenanmeldung und Dashboard öffnen.
6. Im Superadmin-Bereich http://127.0.0.1:5173 erscheinen Firma und Empfehlungsstatus. Die Firmen-Sperre verhindert auch bei bereits bestehenden Sitzungen den Zugriff auf diese Firma; andere berechtigte Firmen bleiben separat nutzbar.

## Klare Grenze der lokalen Bestätigung

Es wird noch keine E-Mail versendet. Der Klartext-Bestätigungstoken wird nur außerhalb des Produktionsmodus bei lokal gebundener API ausgegeben. Für öffentliche Registrierung fehlen noch ein eingerichteter Versandkanal und tatsächlich veröffentlichte Vertrags-/Datenschutzdokumente. Deshalb ist die Registrierung im Produktionsmodus geschlossen; es werden keine erfundenen Rechtstexte bestätigt.

API-Origins: PLATFORM_URL für Superadmin, COMPANY_URL für Firmen-Web. Cookies heißen reluvo_platform und reluvo_company und gelten für getrennte API-Pfade. Eine Plattform-Sitzung ersetzt keine Firmenmitgliedschaft. Eine Registrierungssitzung ist 15 Minuten gültig und erlaubt keinen Dashboardzugriff; eine Firmen-Web-Sitzung gilt acht Stunden und verlangt ein aktives, bestätigtes Konto sowie passende aktive Mitgliedschaften.

## Schutz und Wiederholungen

Pflichttexte, E-Mail, Passwort, Land, deutsche Postleitzahl und Zeitzone werden serverseitig geprüft. Firmenname, Adresse, Benutzerkonto, Inhaber-Mitgliedschaft und Empfehlungszuordnung entstehen zusammen in einer Transaktion. Ein zufälliger Registrierungsschlüssel verhindert eine zweite Firma bei Wiederholung derselben Anfrage. Ein bestehendes Benutzerkonto kann nur nach korrekter Anmeldung wiederverwendet werden; eingereichte Namen und eine andere E-Mail überschreiben es nicht.

RLS beschränkt Firmen, Mitgliedschaften, Sitzungen, Bestätigungen und Empfehlungen. Der API-Benutzer ist kein Superuser und hat kein BYPASSRLS. Der geprüfte Kontext gilt nur für die aktuelle Transaktion und darf nicht in spätere Poolanfragen übergehen. Globale Kontosperren und Passwortänderungen betreffen auch Firmenzugänge. Mitarbeiter erhalten allein durch eine EMPLOYEE-Mitgliedschaft keinen Webzugang.

## Empfehlungen

Ein Name bleibt zur Prüfung vorgemerkt. Ein aktiver Code ordnet eine Empfehlung eindeutig zu. Unbekannte oder gesperrte Codes sowie Selbstempfehlungen werden abgewiesen. Superadmins erstellen Codes nur für vorhandene aktive Konten und können sie sperren. Ein bereits aktiver Code desselben Benutzers wird wiederverwendet. Bestehende Zuordnungen bleiben historisch erhalten.

Eine Zuordnung ist keine Bonusfreigabe: Es gibt keine Beträge, Gutschriften oder Auszahlungen. Die Regeln dafür werden weiterhin separat festgelegt.

## Fach-Apps

Die Einstiege Personal, Zeiterfassung, Projekte, Rechnungen, Dokumente und Chat werden unabhängig nachgeladen und besitzen eigene Frontend-Bereiche. Ihre Fachfunktionen sind in Vorbereitung. Die künftige Paket-/Modulfreischaltung benötigt eigene geprüfte Backend-Regeln und Tabellen; eine Kachel gewährt keine Geschäftsberechtigung. Architektur: [Getrennte Apps](modular-apps.md).

## Prüfung

Die API-Tests verwenden isolierte Schemas und für die Firmenprüfungen eine eingeschränkte Datenbankrolle. Prüfungen umfassen Pflichtfelder, Bestätigung, Codezuordnung, Kontowiederverwendung, Sitzungsbereiche, Fremdfirmenzugriff, EMPLOYEE-Ausschluss, Plattform-Sperren und RLS-Kontextbereinigung. Browserprüfungen verwenden eigene vorübergehende Testdaten, keine echten Firmenkonten.

Stand 05.11.2026: Alle 19 API-Tests bestehen ohne übersprungene Tests. Beide Webanwendungen bestehen Typprüfung und Build. Der zusätzliche verbundene Browserlauf ist wegen erheblicher lokaler Speicherknappheit und Browser-Start-/Ladezeitüberschreitungen noch nicht erfolgreich abgeschlossen; er gilt nicht als bestanden.

Lokaler Abschluss: Firmen-Web (5174), Plattform-Web (5173) und API-Healthcheck (3000) antworten mit HTTP 200. Anonyme Sitzungsabfragen über beide Web-Proxys werden mit HTTP 401 abgewiesen. Die zwei gemeldeten Formatabweichungen wurden mit Prettier korrigiert; git diff --check besteht. Umgebungsdateien und lokale PostgreSQL-Daten werden durch Git ignoriert. Der Stand ist lokal und wurde nicht gepusht.
