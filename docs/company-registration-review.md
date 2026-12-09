# Firmenregistrierung und Empfehlungen – zur Freigabe

Status: am 05.11.2026 durch Product Owner ausdrücklich freigegeben. Erweiterung von users und die sechs neuen Tabellen werden gemäß diesem Entwurf umgesetzt. Bonusbuchungen und kommerzielle Modulfreischaltungen bleiben separat freizugeben.

## Grundlage und Umfang

Grundlage sind ReluvoAI_Projektkonzept_v0.1.pdf, Seiten 5, 9, 10 und 15, die freigegebene Trennung von Plattform-/Firmenrechten und der neue Wunsch nach Empfehlungen per Name oder Code. Die Konzeptvorschläge zu Detailregeln bleiben Vorschläge. Mehrere Superadmins sind durch die spätere ausdrückliche Vorgabe bereits erlaubt.

Der ursprüngliche Prüfentwurf unter /registrieren hatte vier Schritte ohne Speicherung. Nach der ausdrücklichen Freigabe wird der Ablauf an echte Registrierung, Bestätigung und Anmeldung angebunden. Aktueller Umsetzungsstand: [Firmenzugang](company-onboarding.md). Es werden weiterhin keine Bonusbeträge erzeugt. Passwörter erscheinen nicht in der Zusammenfassung und werden weder protokolliert noch in Browser-Speichern abgelegt.

Vorschlag für den nächsten technischen Umfang: Registrierung mit E-Mail-Bestätigung, Firma und Inhaber-Mitgliedschaft atomar, separater Firmen-Web-Zugang und nachvollziehbare Empfehlungszuordnung. Bestandskonten werden nach Anmeldung wiederverwendet. Preislisten, Warenkorb, Abonnementpositionen, 14-tägige Testphase, Zahlungen und Bonusbuchungen bleiben ein weiterer, separat zu prüfender Schritt. Diese im Konzept enthaltenen Abläufe werden durch den aktuellen Entwurf nicht als umgesetzt ausgewiesen.

## Formular

| Gruppe         | Pflicht                                                                | Optional                                                                                                         |
| -------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Firma          | Offizieller Name; Straße/Hausnummer; Postleitzahl; Ort; Land; Zeitzone | Rechtsform, Branche, Teamgrößenbereich, Adresszusatz, Umsatzsteuer-ID, Telefon, abweichende Firmenkontakt-E-Mail |
| Inhaber-Zugang | Vorname, Nachname, eigene E-Mail, Passwort und Wiederholung            | Kein Geburtstag, kein Ausweisdokument und keine Bank-/Kartendaten                                                |
| Herkunft       | Keine                                                                  | Marketingquelle; Empfehlung ja/nein, bei ja wahlweise Name oder Code                                             |
| Prüfen         | Zusammenfassung, Passwort bleibt verborgen                             | Zurückspringen und Angaben bearbeiten                                                                            |

Deutschland und Europe/Berlin sind sichtbare, veränderbare Vorgaben. Länder werden unabhängig von der Sprache ausgewählt. Nur für Deutschland wird im Entwurf eine fünfstellige Postleitzahl verlangt. Die Firmenadresse ist noch kein versioniertes Rechnungsprofil. Optionale Angaben dürfen leer bleiben. Die geschätzte Teamgröße ist keine gebuchte Mitarbeiterzahl.

Rechtstexte und veröffentlichte Versionskennungen existieren noch nicht. Der Entwurf verlangt deshalb keine Bestätigung erfundener AGB oder Datenschutzerklärungen. Vor echter Freischaltung müssen die tatsächlich geltenden Dokumente eingebunden werden. Eine E-Mail-Bestätigung bestätigt den Postfachzugriff, nicht automatisch die Vertretungsberechtigung für eine Firma.

## Vorgeschlagene Abläufe

1. Neues Konto: Pflichtangaben serverseitig validieren, Passwort hashen, Firma und OWNER-Mitgliedschaft mit Bestätigungsstatus gemeinsam anlegen. Erfolg wiederholter Anfragen darf keine zweite Firma erzeugen; vor der Anbindung ist dafür ein kurzlebiger Idempotenzschlüssel zu verwenden.
2. Bestehende E-Mail: vorhandenes Konto zuerst authentifizieren. Nie das bestehende Passwort ersetzen oder anhand einer E-Mail-Adresse allein neue Rechte vergeben. Eine zeitlich begrenzte Registrierungssitzung darf nur den neuen Firmenantrag erlauben.
3. Einmaligen Bestätigungslink ausgeben/versenden; Token nur gehasht speichern, 24 Stunden gültig. Erneutes Ausstellen widerruft alte Links für denselben Zweck und dieselbe Firma.
4. Nach Bestätigung Firma und OWNER-Mitgliedschaft atomar aktivieren. Vorschlag: keine zusätzliche manuelle Superadminfreigabe im Standardfall; Superadmins können die Firma separat sperren. Diese Aktivierungsregel ist zu bestätigen.
5. Firmen-Web-Anmeldung verlangt aktives Konto, verifizierte E-Mail, aktive Firma und mindestens eine passende OWNER-/ADMIN-Mitgliedschaft. EMPLOYEE allein erhält keinen Firmen-Web-Zugang. Jeder Zugriff auf eine konkrete Firma prüft deren Mitgliedschaft erneut.
6. Empfehlungscode eindeutig auflösen; ein freier Name wird zur manuellen Zuordnung vorgemerkt. Keine Zuordnung und keine Buchung anhand einer bloßen Namensähnlichkeit.

Ein aktiver OWNER je Firma ist weiterhin ein Vorschlag aus dem Konzept, noch keine bestätigte Detailregel. Für diesen Vorschlag: genau ein aktiver OWNER, kein Entfernen ohne atomare Übergabe. Weitere ADMINs und deren Einladungen folgen nach dem Registrierungsfundament; dafür sind zusätzliche Rechte und gegebenenfalls Tabellen separat vorzustellen.

## Gemeinsame technische Regeln

Alle neuen Primärschlüssel sind UUID. Zeitpunkte sind timestamptz; created_at und updated_at werden serverseitig gesetzt. Pflichttexte sind nach Kürzen nicht leer. Fremdschlüssel verhindern verwaiste Beziehungen; zunächst keine unkontrollierten Löschkaskaden. Archivierung/Widerruf beendet die Nutzung, Historie bleibt erhalten. Ein endgültiges Lösch-/Aufbewahrungskonzept ist separat festzulegen.

Kein Benutzer kann company_id, Rolle, Status, Empfehlenden oder verifizierte Kennzeichen ungeprüft vorgeben. Registrierungs-, Konto- und Empfehlungsoperationen werden im Backend ausgeführt. Rechteänderungen und administrative Zuordnungen werden im vorhandenen Plattform-Audit mit erlaubten Metadaten protokolliert; keine Passwörter/Token und keine vollständigen Formularinhalte im Audit.

Mandantenbezogene Tabellen erhalten company_id und RLS für die API-Rolle ohne BYPASSRLS. Kontext wird erst nach Rechteprüfung je Transaktion gesetzt. Registrierung darf nur über den gezielten Anlage-Anwendungsfall neue Zeilen erzeugen. Separate Superadmin-Anwendungsfälle verwenden überprüfte Plattformrechte und einen protokollierten Firmenkontext. Ein mitgesendeter Superadmin-Schalter erzeugt keinen Bypass.

### 1. Bestehende Tabelle users ergänzen

Zweck: globales Benutzerkonto mit Name und verifizierter E-Mail; Plattformrechte bleiben in platform_admins. Keine Firma am globalen Benutzerkonto.

| Neues Feld        | Typ/Pflicht/Vorgabe                            | Bedeutung                                       |
| ----------------- | ---------------------------------------------- | ----------------------------------------------- |
| first_name        | varchar(100), zunächst NULL für Bestandskonten | Vorname, bei neuer Firmenregistrierung Pflicht  |
| last_name         | varchar(100), zunächst NULL für Bestandskonten | Nachname, bei neuer Firmenregistrierung Pflicht |
| email_verified_at | timestamptz, NULL bis bestätigt                | Zeitpunkt der bestätigten Kontoadresse          |

Vorhandene Felder und Kennungen bleiben erhalten. Vorhandene Superadmins werden nicht ausgesperrt und ihre E-Mail wird nicht stillschweigend als bestätigt markiert. Die neue Bestätigungspflicht gilt für die neuen Firmenabläufe. Bestehende eindeutige E-Mail bleibt der Index für Kontowiederverwendung. Eigene Profiländerungen nur nach Anmeldung; administrative Änderungen nur über explizite Berechtigungen. E-Mail-Wechsel muss eine neue Bestätigung verlangen und ist ein gesonderter Ablauf.

### 2. companies

Zweck: Firmenmandant und operatives Firmenprofil, zuständig: Firmen-Modul.

| Feld                   | Typ / Pflicht / Vorgabe                      | Bedeutung                                                                         |
| ---------------------- | -------------------------------------------- | --------------------------------------------------------------------------------- |
| id                     | uuid, Pflicht, generiert, Primärschlüssel    | Feste Firmenkennung                                                               |
| legal_name             | varchar(200), Pflicht                        | Offizieller Firmenname, nicht global eindeutig                                    |
| legal_form             | varchar(80), optional                        | Angegebene Rechtsform                                                             |
| industry               | varchar(100), optional                       | Branche                                                                           |
| team_size_band         | text, optional                               | 1, 2-10, 11-50, 51-250 oder 251+; keine Platzbuchung                              |
| address_line_1         | varchar(200), Pflicht                        | Straße und Hausnummer                                                             |
| address_line_2         | varchar(200), optional                       | Adresszusatz                                                                      |
| postal_code            | varchar(20), Pflicht                         | Landesspezifische Postleitzahl                                                    |
| city                   | varchar(120), Pflicht                        | Ort                                                                               |
| country_code           | char(2), Pflicht                             | Unterstützter Ländercode, z. B. DE                                                |
| timezone               | text, Pflicht                                | Geprüfte IANA-Zeitzone, z. B. Europe/Berlin                                       |
| vat_id                 | varchar(32), optional                        | Umsatzsteuer-ID, keine automatische Inhaberschaftsprüfung                         |
| contact_phone          | varchar(50), optional                        | Firmenkontakt                                                                     |
| contact_email          | varchar(254), optional                       | Abweichende Firmenkontaktadresse                                                  |
| registration_source    | text, optional                               | search/social/recommendation/event/other; getrennt vom Bonus                      |
| status                 | text, Pflicht, pending_verification          | pending_verification/active/blocked/archived                                      |
| created_by_user_id     | uuid, Pflicht, FK users                      | Ursprünglicher registrierender Benutzer                                           |
| registration_key_hash  | text, Pflicht, eindeutig                     | Hash eines zufälligen Wiederholungsschlüssels, keine aus Daten berechnete Kennung |
| terms_version          | text, optional bis echte Dokumente vorhanden | Tatsächlich bestätigte Nutzungsbedingungen                                        |
| privacy_notice_version | text, optional bis echte Dokumente vorhanden | Angezeigte Datenschutzhinweise                                                    |
| terms_accepted_at      | timestamptz, optional bis Freischaltung      | Bestätigung tatsächlicher Bedingungen, nicht aus Preview übernehmen               |
| created_at, updated_at | timestamptz, Pflicht, serverseitig           | Anlage und letzte Änderung                                                        |

Indizes: Primärschlüssel, eindeutiger registration_key_hash, status, created_by_user_id; Namen/VAT für Suche bei tatsächlichem Bedarf indizieren. Keine harte Namens- oder VAT-Eindeutigkeit erfinden; mögliche Doppelregistrierungen werden geprüft. Bedingungen/Versionskennungen dürfen nur zusammen mit dem tatsächlichen Vorgang gesetzt werden. Für echte öffentliche Registrierung muss die Konditionsbestätigung vorhanden sein; die Freischaltung bleibt bis zu realen Dokumenten geschlossen.

Rechte: registrierender authentifizierter Benutzer legt über den beschränkten Registrierungsfall eine Firma an; aktive OWNER und konkret berechtigte ADMINs lesen/bearbeiten deren Profil. Superadmin sieht/sperrt über den separaten Plattformpfad. Statusänderungen und OWNER-Anlage gemeinsam transaktional; Registrierungsschlüssel verhindert Doppelanlage bei Netzwerkwiederholung. Die Firma wird archiviert statt mitsamt späteren Geschäftsdaten gelöscht.

### 3. company_memberships

Zweck: Benutzerrechte je Firma; kein Personalprofil. Zuständig: Firmenzugang/Berechtigungen.

| Feld                   | Typ / Pflicht / Vorgabe                   | Bedeutung                            |
| ---------------------- | ----------------------------------------- | ------------------------------------ |
| id                     | uuid, Pflicht, generiert, Primärschlüssel | Mitgliedschaft                       |
| company_id             | uuid, Pflicht, FK companies               | Firmenkontext                        |
| user_id                | uuid, Pflicht, FK users                   | Globaler Benutzer                    |
| role                   | text, Pflicht                             | OWNER/ADMIN/EMPLOYEE                 |
| status                 | text, Pflicht, pending                    | pending/active/revoked               |
| created_at, updated_at | timestamptz, Pflicht                      | Historische Anlage / letzte Änderung |
| revoked_at             | timestamptz, optional                     | Ende der Berechtigung                |

Eindeutig company_id + user_id; Indizes auf user_id und company_id + status. Vorschlag: partieller eindeutiger Index company_id für aktive OWNER, zusätzlich Transaktionsprüfung gegen Entfernen des letzten Inhabers. Rolle aus dem Registrierungsfall ist OWNER; niemals frei aus dem Formular übernehmen. Eine Registrierung erzeugt kein Mitarbeiterprofil. Eigene Mitgliedschaften dürfen eingesehen werden; Vergabe/Entzug nur mit explizitem Firmenrecht bzw. kontrolliertem Plattformzugriff. Sperre/Widerruf wirkt auf bestehende Sitzungen und jeden weiteren Firmenzugriff.

### 4. company_sessions

Zweck: getrennte Registrierungssitzungen und Firmen-Web-Sitzungen, zuständig: Identität/Zugang. Keine Plattform-Sitzung akzeptieren. Mobile erhält später einen eigenen, separat geprüften Sitzungsablauf.

| Feld       | Typ / Pflicht / Vorgabe  | Bedeutung                                        |
| ---------- | ------------------------ | ------------------------------------------------ |
| id         | uuid, Pflicht, generiert | Primärschlüssel                                  |
| user_id    | uuid, Pflicht, FK users  | Angemeldete Identität                            |
| token_hash | text, Pflicht, eindeutig | Nur Hash des zufälligen Sitzungstokens           |
| scope      | text, Pflicht            | registration oder company_web                    |
| created_at | timestamptz, Pflicht     | Sitzungsbeginn                                   |
| expires_at | timestamptz, Pflicht     | registration: 15 Minuten; company_web: 8 Stunden |
| revoked_at | timestamptz, optional    | Abmeldung/Sperre                                 |

Global je Benutzer; keine implizite Firmenberechtigung durch die Sitzung. Die konkrete Firma wird je Anfrage gegen die aktive Mitgliedschaft geprüft. Registrierungssitzung darf nur Anlage/Bestätigung einer neuen Firma vorbereiten, keine vorhandenen Firmendaten abrufen. Eindeutiger Tokenindex, Benutzer- und Ablaufindex. Ablauf nach Beginn; globale Kontosperre/Passwortwechsel beendet auch diese Sitzungen. Ein bloßer Rollenwechsel muss mindestens alle betroffenen Firmenzugriffe sofort sperren. HttpOnly-/Secure-Cookie, exakter Firmen-Web-Origin und CSRF-Prüfung wie beim Plattformzugang.

### 5. company_email_verifications

Zweck: einmalige E-Mail-Bestätigung für einen konkreten Registrierungsablauf, zuständig: Identität/Registrierung.

| Feld                    | Typ / Pflicht / Vorgabe     | Bedeutung                                  |
| ----------------------- | --------------------------- | ------------------------------------------ |
| id                      | uuid, Pflicht, generiert    | Primärschlüssel                            |
| company_id              | uuid, Pflicht, FK companies | Zu bestätigende Firma                      |
| user_id                 | uuid, Pflicht, FK users     | Registrierendes Konto                      |
| email                   | varchar(254), Pflicht       | Zu bestätigende normalisierte Adresse      |
| token_hash              | text, Pflicht, eindeutig    | Nur Hash des einmaligen Tokens             |
| created_at              | timestamptz, Pflicht        | Ausstellung                                |
| expires_at              | timestamptz, Pflicht        | Nach 24 Stunden                            |
| consumed_at, revoked_at | timestamptz, optional       | Verbraucht oder widerrufen, niemals beides |

Indizes: token_hash eindeutig, company_id + user_id und expires_at. Benutzer muss zum Antrag/registrierenden OWNER passen. Bestätigungsadresse muss noch aktuell sein. Wiederholte Bestätigung erzeugt keine zweite Aktivierung; Neuversand widerruft vorherige offene Tokens desselben Vorgangs. Bestätigung aktiviert Firma und Mitgliedschaft atomar und setzt email_verified_at. Öffentlich nur der eng begrenzte Token-Anwendungsfall, keine Token-/Kontolisten. Versandkanal ist vor echter E-Mail-Zustellung zu konfigurieren; lokal kann ein einmalig angezeigter Bestätigungslink verwendet werden.

### 6. referral_codes

Zweck: eindeutige, überprüfbare Empfehlungscodes, zuständig: Empfehlungs-Modul. Global, weil Empfehlende und geworbene Firma unterschiedliche Firmenkontexte haben können.

| Feld               | Typ / Pflicht / Vorgabe         | Bedeutung                                                             |
| ------------------ | ------------------------------- | --------------------------------------------------------------------- |
| id                 | uuid, Pflicht, generiert        | Primärschlüssel                                                       |
| code               | varchar(32), Pflicht, eindeutig | Kanonischer Code: Großbuchstaben, Ziffern, Bindestriche; 4–32 Zeichen |
| owner_user_id      | uuid, Pflicht, FK users         | Fest zugeordneter Empfehlender                                        |
| status             | text, Pflicht, active           | active/disabled                                                       |
| created_by_user_id | uuid, Pflicht, FK users         | Autorisierter Aussteller                                              |
| created_at         | timestamptz, Pflicht            | Ausstellung                                                           |
| disabled_at        | timestamptz, optional           | Sperrung                                                              |

Eindeutiger Code; Vorschlag: maximal ein aktiver Code je Benutzer über partiellen eindeutigen Index. Kombination id + owner_user_id wird zusätzlich als Ziel für die nachvollziehbare Zuordnung abgesichert. Code nicht nachträglich einer anderen Person geben. Bei Sperre bleiben vorhandene Zuordnungen historisch erhalten. Öffentliche Registrierung darf einen Code prüfen, aber keine Eigentümerliste oder Kontodaten abfragen. Codes erstellen/sperren zunächst nur Superadmin; eigene Codes später nur für den jeweils berechtigten Benutzer anzeigen. Externe Personen ohne Benutzerkonto können zunächst per Name genannt, aber nicht automatisch einem Konto oder Bonus zugeordnet werden.

### 7. company_referrals

Zweck: genau eine nachvollziehbare Empfehlung je registrierter Firma; keine finanzielle Bonusbuchung. Zuständig: Empfehlungs-Modul.

| Feld                   | Typ / Pflicht / Vorgabe                | Bedeutung                                        |
| ---------------------- | -------------------------------------- | ------------------------------------------------ |
| id                     | uuid, Pflicht, generiert               | Primärschlüssel                                  |
| company_id             | uuid, Pflicht, eindeutig, FK companies | Geworbene Firma / Firmenkontext                  |
| source                 | text, Pflicht                          | code oder name                                   |
| submitted_code         | varchar(32), optional je source        | Bei Code: tatsächlich eingereichter Code         |
| submitted_name         | varchar(120), optional je source       | Bei Name: tatsächlich eingegebener Name          |
| referral_code_id       | uuid, optional, FK referral_codes      | Aufgelöster gültiger Code                        |
| referrer_user_id       | uuid, optional, FK users               | Geprüft zugeordneter Empfehlender                |
| status                 | text, Pflicht                          | pending/attributed/rejected; keine Bonusfreigabe |
| reviewed_by_user_id    | uuid, optional, FK users               | Bearbeitender Superadmin bei manueller Zuordnung |
| reviewed_at            | timestamptz, optional                  | Zeitpunkt der Zuordnung/Prüfung                  |
| created_at, updated_at | timestamptz, Pflicht                   | Erfassung und letzte Änderung                    |

Bei source=code ist submitted_code Pflicht, submitted_name leer und ein aktiver Code muss zum Registrierungszeitpunkt aufgelöst werden. Zusammengesetzter Fremdschlüssel referral_code_id + referrer_user_id verhindert einen abweichenden Code-Eigentümer. Bei source=name ist submitted_name Pflicht, submitted_code leer; referrer_user_id bleibt bis zur ausdrücklichen Prüfung NULL. Pflichtprüfung gegen Selbstempfehlung anhand des registrierenden Benutzers; keine stillschweigende Zuordnung anhand gleicher Namen. Firmen können Empfehlungen nicht nach Belieben nachträglich umhängen. Korrekturen nur durch Superadmin mit Audit.

Index company_id eindeutig; referrer_user_id + status und status + created_at für Prüfung. Nur Superadmin liest/zuordnet firmenübergreifend. Firmen-OWNER sieht nur die eigene eingereichte Empfehlung; der Empfehlende erhält nicht automatisch Firmendaten oder Einsicht in fremde Umsätze. Unbekannte Codes führen zur verständlichen Feldkorrektur, nicht zu einer erfundenen gültigen Zuordnung. Vorschlag: nach fehlgeschlagenem Code ausdrücklich ohne Empfehlung oder mit Name fortfahren können.

## Bonusprogramm – ausdrücklich offen

Der aktuelle Schritt erfasst und prüft nur die Empfehlung. Vor einer Bonus-Tabelle oder Gutschrift sind zu bestätigen:

- Wer erhält den Bonus: die Person, deren Firma oder beide Seiten?
- Welche Form: Rabatt, Abo-Gutschrift oder eine andere Leistung?
- Wann qualifiziert die Empfehlung? Vorschlag erst nach bestätigter erster Zahlung, nicht allein durch Registrierung; noch nicht freigegeben.
- Höhe, Obergrenze und Mehrfachempfehlungen.
- Rücknahme bei Storno/Erstattung und Behandlung von Mehrfach- oder Selbstempfehlungen.

Ohne diese Regeln keine Geldbeträge, kein Guthabenkonto, keine automatische Auszahlung und keine zugesagte Prämie. Eine spätere Bonus-/Gutschriftentabelle wird erneut mit Feldern, Beziehungen, Rechten und Integritätsregeln vorgelegt.

## Zur Freigabe

Dieser Vorschlag umfasst eine Erweiterung von users sowie sechs neue Tabellen. Vor Umsetzung bitte Datenfelder, Registrierung per E-Mail-Bestätigung, OWNER-Regel, Sitzungslaufzeiten und Empfehlungszuordnung prüfen. Die ausdrückliche Zustimmung liegt vor. Änderungen außerhalb dieses Umfangs werden erneut vorgestellt.
