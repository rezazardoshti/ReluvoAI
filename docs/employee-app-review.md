# Mitarbeiter-App: Funktionsumfang und Tabellenprüfung

Stand: 06.11.2026, überarbeitet nach den Ergänzungen zu Rollen, freiwilligem Passwortwechsel, Beschäftigungsarten und Projektzeiten. Status: überarbeiteter Schritt 1 einschließlich Tabellen und Regeln am 06.11.2026 mit „weiter“ nach ausdrücklicher Freigabefrage genehmigt. Umsetzung begonnen. Die spätere Arbeitszeit-/Urlaubs-/Lohn-Tabellenfreigabe bleibt separat.

## Auftrag und geprüfter Ausgangspunkt

Der Product Owner beauftragt eine echte Mitarbeiterverwaltung im Firmen-Web und einen persönlichen Mitarbeiterzugang ausschließlich in der Android-/iOS-App. Firmenadmins legen Mitarbeiter an und übergeben Personal-ID und Startpasswort. Die Personal-ID bleibt erhalten; Mitarbeiter ändern ihr Passwort selbst. Gewünscht sind Profil, Arbeitszeiten, Urlaub und Jahresanspruch, manuell gepflegte Lohnangaben, Dokumente, Foto sowie relevante Nachweise und Fristen.

Präzisierung des Product Owners: Lohnangaben werden durch den Firmenadmin eingetragen, nicht automatisch berechnet. Die App soll persönliche Angaben und gegebenenfalls eine vom Admin hochgeladene Abrechnung anzeigen.

Geprüft wurden die bestehenden Migrationen 0001/0002, Firmenanmeldung und Sitzungsprüfung, gemeinsame Passwortfunktionen, Firmen-App-Einstiege und die Expo-Mobile-Vorschau. Mitarbeiter-Fachtabellen und mobile Anmeldung existieren noch nicht. Bereits vorhandene Firmen-/Superadmin-Konten und Passwörter müssen erhalten bleiben.

Das Projektkonzept v0.1, insbesondere Seiten 3–5, 8–9, 13 und 17, beschreibt getrennte Firmenrechte, Personalprofile, Beschäftigung, Arbeitszeitmodelle, Aktivierung und nachvollziehbare Urlaubskontobuchungen. Die aktuelle Nutzeranforderung ersetzt den älteren Vorschlag einer gesonderten globalen Login-ID durch die unten vorgeschlagene Kombination aus Firma und sechsstelliger Personal-ID. Mehrere Superadmins sind bereits ausdrücklich zugelassen; die ältere Ein-Superadmin-Passage des Konzepts gilt nicht mehr.

## Vorgeschlagene Produktregeln

1. **Nummer je Firma:** 100000, 100001, 100002 usw. Genau sechs Ziffern, erste Ziffer niemals 0. Jede Nummer ist innerhalb ihrer Firma eindeutig und nach Vergabe unveränderlich. Sperren, Austritt und Wiederaktivierung verändern sie nicht. Keine Wiederverwendung für eine andere Person.
2. **Eindeutige Anmeldung:** Ein stabiler Firmencode ordnet den Zugang zu. Der Mitarbeiter gibt ihn beim ersten Einrichten oder beim Firmenwechsel ein; die App merkt sich nur diese nicht geheime Firmenauswahl. Danach reichen Personal-ID und Passwort. Ein späterer QR-Code darf nur die Firmenauswahl enthalten, niemals ein Passwort oder eine Sitzung.
3. **Grenze offen benennen:** Der Bereich 100000–999999 enthält 900.000 Nummern je Firma über deren Lebensdauer. Es gibt keine zusätzlich eingebaute kleine Mitarbeitergrenze, aber mit sechs Ziffern ist mathematisch keine unbegrenzte Zahl möglich. Bei Erschöpfung wird die Neuanlage klar abgewiesen; Nummern werden weder recycelt noch still verlängert. Ein anderer Nummernbereich benötigt eine neue Produktentscheidung.
4. **Vergebenes Passwort (Nutzervorgabe):** Zufälliges Passwort mit mindestens 16 Zeichen. Es bleibt bis zur freiwilligen Änderung oder zum ausdrücklichen Zurücksetzen gültig; kein einmaliges Passwort, kein automatischer Ablauf und kein freiwilliger Passwortwechsel. Der Mitarbeiter kann sofort die freigegebenen Funktionen nutzen. Der Admin empfiehlt die Änderung; ein Hinweis darf die Nutzung nicht blockieren. Das Passwort wird bei der Ausgabe angezeigt und ausschließlich als Hash gespeichert, später nicht ausgelesen. Eigenes Passwort: 12–128 Zeichen; Augen-Schalter in den Eingabefeldern. Die einmalige Anzeige bedeutet ausdrücklich keine einmalige Gültigkeit.
5. **Wiederherstellung:** Der Admin prüft die Person außerhalb des Systems und stellt ein neues Startpasswort aus. Frühere Passwörter und alle mobilen Sitzungen dieses Personalzugangs werden dabei ungültig. Der Admin kann ein persönliches Passwort niemals auslesen. Sicherheitskritische Ausgabe erfordert erneute Bestätigung des eigenen Admin-Passworts; kein Klartext in Logs, Historie oder späteren API-Antworten.
6. **Profile ohne Login:** Personal kann zunächst als Entwurf ohne Benutzerkonto verwaltet werden. Bei Freigabe des Zugangs entstehen Benutzer, passende Mitgliedschaft und mobiler Zugang atomar. Standardmäßig bietet die Mitarbeiteranlage direkt diese Aktivierung an.
7. **Mehrere Firmen:** Dasselbe Benutzerkonto darf nach nachgewiesener Identität mehreren Firmen angehören. Jede Firmenbeschäftigung hat ihr eigenes Personalprofil und ihre feste Personal-ID. Eine gleiche Kontakt-E-Mail beweist keine Identität und verbindet keine Konten automatisch. Neue Mitarbeiter ohne verknüpftes Konto erhalten einen Benutzer ohne Web-Anmeldedaten. Ein späteres Zusammenführen von Konten ist ein eigener kontrollierter Ablauf.
8. **Genau zwei Firmenrollen (Nutzervorgabe):** ADMIN und EMPLOYEE. Mitarbeiter nutzen ausschließlich ihren persönlichen Bereich in der Mobile-App und haben keinen Zugang zur Adminseite oder zum Firmen-Dashboard. Firmenadmins haben keinen Zugriff auf die Superadmin-Oberfläche oder deren API. Superadmin ist eine getrennt erteilte Plattformberechtigung und entsteht niemals durch Mitarbeiteranlage, Firmenregistrierung oder Adminrolle. Ein Admin kann zusätzlich ein eigenes Personalprofil und einen getrennten mobilen Mitarbeiterzugang besitzen. Die bisherige OWNER-Rolle wird in der vorgeschlagenen Migration zu ADMIN; Firmeninhaberschaft wird als Eigentümerzuordnung der Firma geführt, nicht als dritte Rolle.
9. **Sperren:** Jede geschützte Anfrage prüft Benutzerstatus, Firmenstatus, Mitgliedschaft, Mitarbeiterstatus und Sitzung. Firmen-/Benutzersperren wirken auch auf bereits angemeldete Apps. Ein gesperrter Mitarbeiter kann nicht weiter Zeiten schreiben oder Dateien abrufen. Historische Datensätze bleiben zunächst erhalten.
10. **Skalierbare Bedienung:** Suche, Statusfilter und serverseitige Seitennavigation statt Laden aller Mitarbeiter. Gleichzeitige Anlagen erhalten unterschiedliche Nummern. Wiederholte Übermittlung derselben Anlage erzeugt keinen zweiten Mitarbeiter.

## Vollständiges Zielbild und Umsetzungsschritte

Die folgenden Schritte erhalten jeweils einen echten Ablauf aus Oberfläche, API, Datenbankrechten und Prüfung. Diese Vorlage legt nur für Schritt 1 die Tabellen zur Freigabe vor. Vor den weiteren Tabellen folgen entsprechend der bestehenden Vorgabe eigene konkrete Tabellenprüfungen.

| Schritt                        | Mitarbeiter auf Android/iOS                                                                                                                  | Firmeninhaber / berechtigter Admin                                                                                                            | Weitere Datenfreigabe                                                                                                     |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 1. Personal und Zugang         | Firmenauswahl, ID/Passwort, freiwilliger Passwortwechsel, Heute, eigenes Profil, Passwort ändern, Abmelden, eigene Geräte/Sitzungen abmelden | Mitarbeiter anlegen/suchen/bearbeiten, Zugang ausgeben/zurücksetzen, sperren/reaktivieren/archivieren, Beschäftigungsdaten und Personalrechte | Sieben neue Tabellen und Änderungen an drei vorhandenen Tabellen, unten vollständig vorgestellt                           |
| 2. Arbeitszeit und Urlaub      | Beginn/Pause/Ende, eigene Zeiten, Korrekturanfrage, Urlaub beantragen/stornieren, Jahresanspruch und Rest anzeigen                           | Zeiten prüfen/korrigieren/freigeben, Arbeitszeitmodelle und Feiertage, Jahresanspruch/Übertrag eintragen, Urlaub entscheiden                  | Zeitintervalle, Pausen, Korrekturen, Arbeitszeitmodelle/Kalender, Urlaubsanträge/-tage und unveränderliche Kontobuchungen |
| 3. Lohn und Personalunterlagen | Eigene freigegebene Lohnangaben/Abrechnungen, Foto, Nachweise und Fristen                                                                    | Lohnwerte manuell eintragen und veröffentlichen, Dokumente hochladen/freigeben, Nachweise prüfen und Fristen verwalten                        | Lohnperioden/-einträge, Dateimetadaten/-versionen, Nachweise und gegebenenfalls Fristbenachrichtigungen                   |

Personal und Zeiterfassung bleiben fachlich getrennte Pflichtmodule. Urlaub und Dokumentfunktionen werden über eigene Anwendungsfälle angeschlossen; ihre spätere Paketzuordnung wird nicht durch eine sichtbare mobile Kachel festgeschrieben. Kein fremdes Modul schreibt direkt in die Personaltabellen.

### Regeln für die anschließenden Funktionen

- **Arbeitszuordnung (Nutzervorgabe):** Jede Zeitbuchung wird einem benannten Arbeitsgegenstand derselben Firma zugeordnet. Die Oberfläche verwendet die zur Firma passende Bezeichnung, beispielsweise Projekt/Baustelle, Filiale/Backstube oder Salon/Standort. Name und technische ID werden getrennt geführt; die Zuordnung ist keine frei getippte Zeichenkette. Mitarbeiter wählen nur aktive, für sie freigegebene Einträge ihrer Firma. Der Admin legt sie an und ordnet Mitarbeiter zu. Projekt-/Bereichswechsel schließt das aktuelle Intervall und eröffnet das neue atomar; Zeit wird nicht doppelt gezählt. Während einer laufenden Pause muss diese zuerst beendet werden. Archivieren verhindert neue Buchungen, erhält historische Auswertungen; Umbenennen verliert keine Zeitzuordnung.
- **Auswertung:** Gearbeitete Zeit nach Abzug erfasster Pausen wird nach Mitarbeiter, Zeitraum und Projekt/Bereich summiert; Schichten über Datumsgrenzen werden für Zeitraumsauswertungen korrekt aufgeteilt. Es gibt keinen stillen unzugeordneten Standard. Falls allgemeine Tätigkeiten benötigt werden, legt der Admin einen benannten Eintrag wie Allgemeine Arbeit an. Diese einfache Zuordnung gehört zur Zeitbasis und darf nicht den Kauf einer vollständigen optionalen Projektmanagement-App voraussetzen. Die spätere Projekt-App erweitert/verknüpft dieselbe stabile Zuordnung über einen definierten Modulvertrag. Die benötigten Zuordnungs-, Mitgliedschafts- und Zeittabellen werden vor Schritt 2 konkret vorgestellt.
- **Vertragliche Stunden und Zeitkonto:** Beschäftigungsart und vereinbarte Stunden sind verschiedene Angaben. Minijob bedeutet beispielsweise nicht automatisch eine bestimmte Stundenanzahl. Vertragliche Stunden werden mit Wochen- oder Monatsbasis und Gültigkeitszeitraum gespeichert; Praktikum, Ausbildung und Werkstudent sind eigene Auswahlwerte. Tagesverteilung, Kalender und anrechenbare Abwesenheiten werden in Schritt 2 ergänzt. Erst damit entsteht eine nachvollziehbare Soll-/Ist-Auswertung. Eine positive Differenz wird zunächst als Zeitguthaben ausgewiesen; Freigabe als Überstunden, Übertrag, Abbau oder Auszahlung benötigen eigene bestätigte Regeln. Keine automatische Umrechnung mit pauschal vier Wochen pro Monat und keine Lohnberechnung daraus.

- **Zeit:** App-Anmeldung und Arbeitsbeginn sind verschiedene Vorgänge. Genau eine offene Zeitbuchung und höchstens eine offene Pause pro Mitarbeiter. Serverzeit als Grundlage, Anzeige in Firmenzeitzone, Schichten über Mitternacht und Zeitumstellung berücksichtigen. Doppelte Tastendrücke/Netzwiederholungen dürfen nicht doppelt buchen. Korrekturen sind mit Grund und Historie sichtbar. Offline darf eine Buchung nicht fälschlich als gespeichert erscheinen; zunächst ist eine Serverbestätigung erforderlich.
- **Urlaub:** Der Admin pflegt den Jahresanspruch ausdrücklich; keine erfundenen gesetzlichen oder vertraglichen Standardwerte. Anspruch, Übertrag, Verbrauch, Storno und Korrektur werden als nachvollziehbare Buchungen geführt. Resturlaub ist eine berechnete Ansicht. Gültiges Arbeitszeitmodell, Feiertage und einzelne betroffene Tage bestimmen den Umfang; spätere Vertragsänderungen ändern keine historischen Berechnungen. Jahreswechsel, halbe Tage, Überschneidungen und konkurrierende Genehmigungen werden geprüft. Eigene Anträge werden von einer anderen berechtigten Person entschieden; ein Sonderfall für Einpersonenfirmen wird vor Umsetzung abgestimmt.
- **Lohn (bestätigter Umfang):** Admin trägt Abrechnungszeitraum, Währung, die tatsächlich vorliegenden Brutto-/Nettoangaben und optional Zahlungsdatum/Status manuell ein. Eine hochgeladene PDF-Abrechnung kann zugeordnet werden. Fehlende Werte bleiben leer, nicht 0. Entwürfe sieht nur berechtigtes Personal; Veröffentlichung macht den Eintrag für den betroffenen Mitarbeiter sichtbar. Korrekturen bleiben nachvollziehbar. Keine automatische Berechnung von Lohn, Steuern oder Abgaben, keine Auszahlung.
- **Profil:** Personal-ID ist schreibgeschützt. Vorname/Nachname und Beschäftigungsdaten verwaltet die Firma. Mitarbeiter dürfen eigene Kontaktangaben und später ihr Foto ändern. Passwort ist ausschließlich eine Änderungsfunktion, kein lesbares Profilfeld. Foto und Privatadresse sind keine Pflicht zur erstmaligen Aktivierung.
- **Aufenthalt:** Staatsangehörigkeit, Aufenthaltsstatus und Arbeitserlaubnis sind getrennte Angaben. Es gibt die Zustände nicht erfasst, nicht erforderlich, befristet und unbefristet, soweit fachlich passend; nur befristete Nachweise verlangen ein Enddatum. Keine automatische Gleichsetzung von Staatsangehörigkeit, Aufenthaltstitel und Arbeitserlaubnis. Nachweise und Fristen werden nicht pauschal für alle Beschäftigten verpflichtend.
- **Führungszeugnis:** Vorgeschlagen sind zunächst erforderlicher Nachweistyp, Ausstellungsdatum, geprüft am, geprüft durch und nächste angeforderte Vorlage. Eine Wiedervorlage ist kein erfundenes amtliches Ablaufdatum. Ohne geklärten Verarbeitungszweck und passende Rechtsgrundlage wird diese Funktion für echte Personaldaten nicht aktiviert; weder ein Dokumentupload noch ein Prüfvermerk ist dadurch automatisch rechtlich unbedenklich. Keine pauschale Speicherung von Strafregisterinhalten. Artikel 10 DSGVO ist bei entsprechenden Daten zu beachten.
- **Dateien:** Private Speicherung, autorisierter Download je Mitarbeiter/Firma, Dateityp-/Größenprüfung, Prüfung vor Veröffentlichung und klare Löschregeln. Keine öffentlichen Dateilinks, keine sensiblen Angaben in Push-Vorschauen oder Logs. Lohnunterlagen erhalten getrennte Rechte von gewöhnlichen Profilangaben.
- **Plattform:** Im ersten Schritt zeigt der Superadmin Firmenstatus, Mitarbeiterzahlen und technische Zugangsprobleme, keine Passwörter oder Personalakten. Der im Konzept vorgesehene weitergehende, protokollierte Personalaktenzugriff muss als ausdrücklicher administrativer Firmenkontext mit Anlass, zeitlicher Begrenzung und zusätzlichen Rechten separat umgesetzt werden. Eine Plattform-Sitzung wird nicht als Mitarbeitersitzung akzeptiert.

## Schritt 1: gemeinsame Datenregeln

Die folgenden Angaben sind Vorschläge, keine bereits existierenden Tabellen. `?` bedeutet optional, alle übrigen Felder sind Pflicht. Ohne angegebene Vorgabe wird ein Pflichtwert ausdrücklich vom zuständigen Anwendungsfall geliefert.

- Interne IDs: UUID, serverseitig erzeugt. Sichtbare Personal-ID: ganze Zahl im Bereich 100000–999999. Datum: `date`; Zeitpunkte: `timestamptz` in UTC. `created_at` und `updated_at` haben Vorgabe `now()`; `version` hat Vorgabe 1 und wird bei Änderungen erhöht.
- Jeder neue Firmen-Datensatz trägt `company_id` als UUID-Fremdschlüssel auf `companies`. Beziehungen zwischen Mitarbeiter, Mitgliedschaft, Vertrag, Zugang und Sitzung prüfen die Firma zusätzlich über zusammengesetzte Eindeutigkeiten/Fremdschlüssel; eine zufällig gültige ID einer anderen Firma genügt nie.
- RLS mit `FORCE ROW LEVEL SECURITY` und ein Laufzeitkonto ohne Superuser-/BYPASSRLS-Recht. Firmen-, Benutzer-, Personal- und Berechtigungskontext wird serverseitig nach Authentifizierung bestimmt und nur transaktionslokal gesetzt. Query-/Body-Parameter dürfen ihn nicht ungeprüft setzen. Der bestehende pauschale Plattformkontext erteilt keine Freigabe für neue Personal-Fachtabellen.
- Fremdschlüssel verwenden zunächst `ON DELETE RESTRICT`. Archivieren beendet Zugriff, löscht nicht automatisch Verträge oder Historie. Endgültiges Löschen/Anonymisieren und Aufbewahrungsfristen werden pro Datenart vor echtem Betrieb festgelegt; unbefristete Aufbewahrung ist keine Vorgabe. Vergebene Personalnummern werden auch nach späterem Löschen nicht wiederverwendet.
- Fachänderungen und zugehöriger Audit-Eintrag erfolgen atomar. `version` schützt bearbeitbare Datensätze vor stillem Überschreiben. Konflikte liefern einen verständlichen Hinweis und verlangen Neuladen.
- Keine Passwörter, Passwort-Hashes, Sitzungstokens oder vollständigen Adressen in Audit-Antworten oder Anwendungslogs. Listen liefern nur benötigte Profilfelder.

## Änderungen vorhandener Tabellen

### users: mobile Benutzer ohne Pflicht-E-Mail

Zweck: Die globale Identität bleibt mit `company_memberships` und Audit verbunden; ein Mitarbeiter braucht keine erfundene E-Mail-Adresse.

| Feld / Regel                        | Vorgeschlagene Änderung                                                                                    | Auswirkungen                                                                                        |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| email, bisher text NOT NULL UNIQUE  | Optional für ausschließlich mobile Konten; vorhandene eindeutige normalisierte E-Mails bleiben unverändert | Kontakt-E-Mail des Mitarbeiters liegt im Personalprofil und aktiviert keinen Webzugang              |
| password_hash, bisher text NOT NULL | Optional für ausschließlich mobile Konten                                                                  | Das mobile Passwort liegt in employee_credentials; vorhandene Web-Passwörter werden nicht verändert |
| Paar-Regel                          | E-Mail und Web-Passwort-Hash sind entweder beide vorhanden oder beide NULL                                 | Kein halbfertiger Webzugang; Web-Login weist fehlende Anmeldedaten sicher ab                        |
| status, must_change_password        | Bestehende Web-/Superadmin-Regeln erhalten                                                                 | Globale Sperre wirkt auch mobil; die mobile Anmeldung verlangt keinen Erstpasswortwechsel           |

Kein Mitarbeiter kann diese Felder direkt ändern. Web-Login, Einladung, Benutzerlisten und Passwortwechsel werden gegen mobile Benutzer mit NULL-Werten getestet. Eine vorhandene Firmen-/Plattformidentität wird nur nach nachgewiesener Kontoinhaberschaft verknüpft; ein Firmenadmin darf sich nicht anhand einer E-Mail Zugriff auf eine andere Identität verschaffen. Die bisherigen Regeln für Passwortänderungen gelten weiter; bei Änderung eines globalen Web-Passworts werden zusätzlich mobile Sitzungen dieses Benutzers widerrufen, mobile Passwörter jedoch nicht durch ein unbekanntes Passwort ersetzt.

### companies: mobiler Firmencode und Eigentümerzuordnung

Zusätzliches Pflichtfeld `owner_user_id UUID REFERENCES users(id) ON DELETE RESTRICT`: Eigentümerzuordnung, keine Rolle. Bestehende Zuordnung wird anhand der bisherigen OWNER-Mitgliedschaft übernommen und bei neuen Firmen auf den registrierenden Admin gesetzt. Ein zusammengesetzter Fremdschlüssel `(id, owner_user_id)` verweist auf `(company_id, user_id)` in company_memberships und wird bei gemeinsamer Anlage/Übertragung bis Transaktionsende geprüft. Die Zuordnung muss auf eine aktive ADMIN-Mitgliedschaft zeigen; Rollen-/Statusänderungen und Eigentumsübertragung werden unter Firmensperre gemeinsam geprüft. Für noch nicht bestätigte Firmen darf die zugeordnete ADMIN-Mitgliedschaft pending sein; Aktivierung von Firma und Mitgliedschaft erfolgt atomar. Ein Index auf owner_user_id unterstützt die Prüfung. Die Rolle des Eigentümers wird in der Oberfläche als Admin bezeichnet. Der spätere Übertragungsablauf ist gesondert freizugeben; das gewöhnliche Firmenformular darf dieses Feld nicht ändern.

Neues Pflichtfeld nach Bestandsbefüllung: `employee_login_code varchar(12)`, global eindeutig, normalisiert, Format `RV-` plus acht zufällige Großbuchstaben/Ziffern ohne leicht verwechselbare Zeichen. Beispiel ausschließlich zur Erklärung: `RV-ABCD2345`. Serverseitig kollisionsgeprüft erzeugt; keine Ableitung aus Firmenname oder Mitarbeiterzahl. Bestehende Firmen erhalten einen Code, sonst ändern sich keine Firmenangaben. Unique-Index unterstützt die Anmeldung. Kein Geheimnis und allein keine Zugangsberechtigung. Eigentümer/berechtigte Admins lesen ihn in der Zugangsverwaltung; eine öffentliche Suche über Codes liefert keine Mitarbeiterlisten. Nach Vergabe unveränderlich; ausnahmsweise nötige Rotation wäre ein eigener Ablauf.

Die bestehende RLS-Leseregel beschränkt Firmen bislang auf Verwaltungsrollen. Sie wird um zwei eng begrenzte Lesefälle erweitert: die interne Authentifizierungsabfrage für genau den eingegebenen Firmencode und den bereits authentifizierten Mitarbeiter mit aktiver Mitgliedschaft derselben aktiven Firma. Der Login liefert keine Firmendaten vor erfolgreicher Passwortprüfung; danach gibt die API nur freigegebene Firmeninformationen aus. Daraus entsteht kein Schreibrecht auf Firmenangaben.

### company_memberships: genau zwei Firmenrollen und Personalbezug

Die Rollenregel wird von OWNER/ADMIN/EMPLOYEE auf ADMIN/EMPLOYEE geändert. Bisherige OWNER-Mitgliedschaften werden atomar zu ADMIN; sie bleiben mit der neuen Eigentümerzuordnung verbunden. Der bestehende partielle Index für genau einen OWNER entfällt erst, wenn die neue Zuordnung vollständig befüllt und geprüft ist. Firmenregistrierung, Bestätigung, Anmeldung, Einladungen, Oberflächen, RLS und Tests werden gemeinsam umgestellt; historische Migrationen 0001/0002 werden nicht nachträglich editiert.

Ergänzung eines eindeutigen Schlüssels `(company_id, id, user_id)` für den überprüfbaren Personalbezug. Bestehende RLS-Regeln werden für den nachweislich berechtigten Personal-Anwendungsfall erweitert: Er darf eine EMPLOYEE-Mitgliedschaft derselben Firma erstellen oder widerrufen, aber keine ADMIN-Rolle vergeben. Rolle und Status sind nicht frei aus dem Mitarbeiterformular übernehmbar. Eigene Mitgliedschaften werden weiter nur lesbar, soweit erforderlich. Ein vorhandener ADMIN erhält beim Verknüpfen eines Personalprofils keine herabgestufte Rolle. Entzug oder Herabstufung des letzten aktiven Admins wird atomar verhindert. Die Mitgliedschaft des zugeordneten Inhabers kann nur nach kontrollierter Übertragung entfernt werden.

## Sieben neue Tabellen für Schritt 1

### 1. employee_number_counters — Nummernvergabe je Firma

| Feld        | Typ / Vorgabe            | Bedeutung                                                                          |
| ----------- | ------------------------ | ---------------------------------------------------------------------------------- |
| company_id  | UUID, Primärschlüssel/FK | Genau ein Zähler je Firma                                                          |
| next_number | integer, 100000          | Nächste zu vergebende Personal-ID; 100000–1000000, letzter Wert bedeutet erschöpft |
| updated_at  | Zeitstempel, now()       | Letzte Nummernvergabe                                                              |

Nur der Anlage-Anwendungsfall schreibt. Zählerzeile sperren, Nummer reservieren, Mitarbeiter und Erstellungsereignis in einer Transaktion anlegen. Keine Berechnung mit `MAX()+1`. Kein Zurücksetzen durch Admins; keine Leseansicht für Mitarbeiter. Bei Fehler vor Commit entsteht kein Mitarbeiter; bei erneutem Aufruf nach Commit wird die bestehende Anlage über deren Request-Schlüssel erkannt. PK genügt als Index.

### 2. employees — Personalstamm und feste Personal-ID

| Feld                               | Typ / Vorgabe                      | Bedeutung                                                                                          |
| ---------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------- |
| id, company_id                     | UUID                               | Personalprofil und Firma                                                                           |
| personnel_number                   | integer                            | Unveränderliche sechsstellige ID, z. B. 100000                                                     |
| user_id?, membership_id?           | UUID                               | Gemeinsam leer oder gemeinsam gesetzt; derselbe Benutzer und dieselbe Firma wie die Mitgliedschaft |
| first_name, last_name              | varchar(100)                       | Pflicht, nicht leer oder nur Leerzeichen                                                           |
| contact_email?                     | varchar(254)                       | Kontaktadresse, syntaktisch geprüft; keine automatische Kontoverknüpfung                           |
| phone?                             | varchar(50)                        | Telefonnummer mit begrenzter Länge                                                                 |
| address_line_1?, address_line_2?   | varchar(200)                       | Kontaktanschrift                                                                                   |
| postal_code?, city?, country_code? | varchar(20), varchar(120), char(2) | Anschrift freiwillig; wenn angegeben als vollständiger konsistenter Adresssatz prüfen              |
| status                             | text, draft                        | draft / active / blocked / archived                                                                |
| creation_key                       | UUID                               | Vom Formular einmal erzeugter Wiederholungsschlüssel                                               |
| created_by_user_id                 | UUID/FK users                      | Verantwortlicher Firmenadmin                                                                       |
| archived_at?                       | Zeitstempel                        | Nur bei archiviertem Profil gesetzt                                                                |
| created_at, updated_at, version    | gemeinsame Vorgaben                | Historie und konkurrierende Änderungen                                                             |

Unique `(company_id, personnel_number)`, `(company_id, creation_key)`, `(company_id, membership_id)` bei gesetztem Bezug; zusätzlicher Unique-Schlüssel `(company_id, id)` für Kindtabellen. Zusammengesetzter FK `(company_id, membership_id, user_id)` auf die Mitgliedschaft. Personal-ID und Firma nach Anlage unveränderlich. Such-/Listenindex auf Firma, Status und normalisiertem Namen; Cursor mit stabiler ID statt unbegrenztem Vollabruf.

Inhaber und Admin mit Personalrecht lesen und pflegen Personal ihrer Firma. Mitarbeiter lesen nur ihr verknüpftes Profil und ändern ausschließlich Kontaktfelder über gesonderte Endpunkte. Personalnummer, Status, Mitgliedschaft, Rollen und Namen werden nicht durch Selbstbearbeitung verändert. Ein aktiver mobiler Zugang verlangt ein aktives Profil und eine aktive Mitgliedschaft. Archivierung widerruft mobile Sitzungen und Zugang; bei ADMIN bleibt der getrennte Verwaltungszugang bestehen. Bei reinen EMPLOYEE-Mitgliedschaften wird auch die Mitgliedschaft widerrufen. Reaktivierung prüft alle Voraussetzungen neu.

### 3. employment_contracts — Beschäftigung im Zeitverlauf

| Feld                            | Typ / Vorgabe       | Bedeutung                                                                                                                                                 |
| ------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id, company_id, employee_id     | UUID                | Vertrag gehört zu genau einem Personalprofil derselben Firma                                                                                              |
| valid_from, valid_until?        | date                | Einschließlich gültiger Beschäftigungszeitraum, offenes Ende möglich                                                                                      |
| employment_type                 | text, Pflicht       | full_time (Vollzeit), part_time (Teilzeit), minijob, internship (Praktikum), apprenticeship (Ausbildung), working_student (Werkstudent), other (Sonstige) |
| job_title?, department?         | varchar(120)        | Tätigkeit und Abteilung als Angaben der Firma                                                                                                             |
| hours_basis                     | text, Pflicht       | week oder month: ausdrücklich vereinbarte Stundenbasis                                                                                                    |
| target_minutes                  | integer, Pflicht    | Vereinbarte Dauer in ganzen Minuten; Anzeige/Eingabe als Stunden und Minuten. Beispiel 40 Wochenstunden = 2400 Minuten                                    |
| created_by_user_id              | UUID/FK users       | Bearbeiter                                                                                                                                                |
| created_at, updated_at, version | gemeinsame Vorgaben | Nachvollziehbarkeit                                                                                                                                       |

FK `(company_id, employee_id)` auf employees, Index auf Mitarbeiter und Gültigkeitsbeginn. Ende darf nicht vor Beginn liegen. Gültige Verträge desselben Mitarbeiters überlappen im ersten Umfang nicht; Prüfung gegen parallele Änderungen unter Mitarbeitersperre innerhalb der Transaktion. Spätere Änderungen ab einem Stichtag legen eine neue Periode an. Korrekturen benötigen Grund und Audit; historische Zeit-/Urlaubsberechnungen werden später als eigene Snapshots geführt. Mitarbeiter lesen ihre eigenen Angaben; Inhaber/berechtigte Admins schreiben. Kein Lohn-, Steuer- oder Bankkonto in dieser Tabelle. Arbeitszeitmodelle und Urlaubsanspruch folgen in Schritt 2.

hours_basis und target_minutes sind bei Anlage eines Vertrags Pflicht; ein Personalentwurf ohne angelegten Vertrag bleibt möglich. target_minutes muss positiv sein, bei Wochenbasis höchstens 10080, bei Monatsbasis höchstens 44640 Minuten als rein technische Plausibilitätsgrenze. Diese Grenzen sind keine Aussage über zulässige Arbeitszeit. Eingaben werden ohne Gleitkomma-Rundungsfehler in Minuten umgerechnet. Eine Befristung wird über valid_until beschrieben und nicht mit Beschäftigungsart vermischt. Ohne vollständiges Arbeitszeitmodell wird noch kein Überstundenwert behauptet. Änderungen der vereinbarten Stunden haben ein Wirksamkeitsdatum und schreiben die Vergangenheit nicht um.

### 4. employee_credentials — ausschließlich mobiler Personalzugang

| Feld                                         | Typ / Vorgabe         | Bedeutung                                                                       |
| -------------------------------------------- | --------------------- | ------------------------------------------------------------------------------- |
| employee_id                                  | UUID, Primärschlüssel | Genau ein mobiler Passwortzugang je Personalprofil                              |
| company_id                                   | UUID                  | Abgesicherter Firmenbezug                                                       |
| password_hash                                | text                  | Salt und Passwort-Hash mit bestehender sicherer Hash-Funktion; niemals Klartext |
| disabled_at?                                 | Zeitstempel           | Zugang widerrufen, unabhängig von historischen Personaldaten                    |
| credential_version                           | integer, 1            | Bei jeder Passwortänderung/Zurücksetzung erhöhen                                |
| issued_by_user_id                            | UUID/FK users         | Ausstellender Admin                                                             |
| password_changed_at?, created_at, updated_at | Zeitstempel           | Letzter eigener Wechsel und technische Historie                                 |

FK `(company_id, employee_id)` auf employees. Ein Zugang verlangt eine verknüpfte aktive Mitgliedschaft; Anlage und Aktivierung sind atomar. Hash-Zugriff ausschließlich innerhalb des Authentifizierungs-Anwendungsfalls; keine Listen-/Profil-API liefert ihn aus. Admins können nur Ausstellung/Reset/Widerruf auslösen. Mitarbeiter ändern das Passwort nach Prüfung des aktuellen Passworts; andere Sitzungen werden widerrufen, die aktuelle Sitzung wird ersetzt. Wiederholte falsche Logins werden nach Firmen-/Personal-ID und Herkunft begrenzt; unbekannte Nummern erhalten dieselbe allgemeine Fehlermeldung. Die sechsstellige ID ist kein Geheimnis.

### 5. employee_mobile_sessions — widerrufbare Gerätesitzungen

| Feld                        | Typ / Vorgabe              | Bedeutung                                                                       |
| --------------------------- | -------------------------- | ------------------------------------------------------------------------------- |
| id, company_id, employee_id | UUID                       | Sitzung und eindeutiger Personalbezug                                           |
| token_hash                  | text, unique               | Hash eines zufälligen Sitzungstokens                                            |
| scope                       | text, fest employee_mobile | Ausschließlich persönlicher mobiler Zugang                                      |
| credential_version          | integer                    | Passwortversion bei Ausstellung                                                 |
| device_label?               | varchar(100)               | Freiwillige Gerätebezeichnung, keine Hardwarekennung                            |
| created_at, expires_at      | Zeitstempel                | Sitzung: 7 Tage feste Laufzeit; dies beendet nicht die Gültigkeit des Passworts |
| revoked_at?, last_seen_at?  | Zeitstempel                | Widerruf und begrenzt aktualisierte letzte Verwendung                           |

FK `(company_id, employee_id)` auf employees; Index auf Mitarbeiter/Widerruf/Ablauf, unique Token-Hash. Es gibt keine eingeschränkte Erstwechsel-Sitzung; ein gültiges vergebenes Passwort führt direkt zur normalen mobilen Sitzung. Auf jedem Aufruf wird die Passwortversion verglichen und der vollständige aktive Firmen-/Personal-/Benutzerkontext neu geprüft. Kein stilles Umwandeln einer Web- oder Plattform-Sitzung. App speichert das Sitzungstoken im geschützten Betriebssystemspeicher, niemals das Passwort; kein Token in URLs. Produktiv HTTPS. Im ersten Umfang erneute Anmeldung nach sieben Tagen, kein ungetesteter Refresh-Token-Mechanismus.

Mitarbeiter sehen und widerrufen ihre eigenen Sitzungen. Berechtigte Admins widerrufen bei Reset/Sperre die Sitzungen des betroffenen Personalzugangs. Gerätebezeichnung beweist keine Geräteidentität. Mobile-only ist eine Trennung von Produktoberfläche und Berechtigungen, keine Behauptung, dass ein HTTP-Endpunkt technisch nur von echten Smartphones aufgerufen werden kann.

### 6. company_staff_permissions — ausdrückliche Rechte für Personalverwaltung

| Feld                               | Typ / Vorgabe       | Bedeutung                                                                            |
| ---------------------------------- | ------------------- | ------------------------------------------------------------------------------------ |
| company_id, membership_id, user_id | UUID                | Primärschlüssel (company_id, membership_id), zusammengesetzter FK auf Mitgliedschaft |
| can_manage_staff                   | boolean, false      | Profile/Verträge verwalten, Zugang ausstellen/zurücksetzen/sperren                   |
| granted_by_user_id                 | UUID/FK users       | Inhaber, der das Recht vergibt                                                       |
| created_at, updated_at, version    | gemeinsame Vorgaben | Letzte Rechtevergabe                                                                 |

Nur der aktive Firmeninhaber darf diese Zeile für eine aktive ADMIN-Mitgliedschaft seiner Firma setzen. Der über companies.owner_user_id zugeordnete Inhaber besitzt als ADMIN das Verwaltungsrecht; dafür existiert keine zusätzliche Rolle. EMPLOYEE kann dieses Recht nicht erhalten. Rolle, Mitgliedschaftsstatus und konkretes Recht werden bei jeder Aktion gemeinsam geprüft. Ein ADMIN sieht in der Personal-App einen fehlenden Zugriff verständlich angezeigt, bis der Inhaber das Recht erteilt. Kein pauschales Lohn-/Nachweis-/Urlaubsrecht: zusätzliche Rechte werden mit den jeweiligen späteren Tabellen vorgestellt. Rechteänderungen werden protokolliert und wirken sofort. Der PK deckt die Zugriffsabfrage ab.

### 7. employee_audit_events — nachvollziehbare Personal- und Zugangsaktionen

| Feld                   | Typ / Vorgabe      | Bedeutung                                                                                                               |
| ---------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| id, company_id         | UUID               | Ereignis und Firma                                                                                                      |
| employee_id?           | UUID               | Betroffenes Personalprofil; bei allgemeiner Personalrechtevergabe optional                                              |
| actor_user_id          | UUID/FK users      | Handelnder Benutzer                                                                                                     |
| action                 | varchar(80)        | Begrenzter Katalog, etwa employee.created, credentials.reset, session.revoked                                           |
| target_type, target_id | varchar(40), UUID  | Betroffenes Profil, Vertrag, Sitzung oder Recht                                                                         |
| outcome                | text               | success / failure                                                                                                       |
| details                | JSON-Objekt, leer  | Nur erlaubte Metadaten wie geänderte Feldnamen, Statuswechsel, Grund; keine Geheimnisse oder vollständigen Profilkopien |
| created_at             | Zeitstempel, now() | Zeitpunkt                                                                                                               |

Firmenbezug des optionalen Mitarbeiters per zusammengesetztem FK abgesichert. Indizes `(company_id, created_at, id)` und `(company_id, employee_id, created_at)`. Laufzeitrolle darf INSERT und erlaubte SELECTs, kein UPDATE/DELETE. Erfolgreiche Fachänderungen und Ereignisse gemeinsam committen; fehlgeschlagene Anmeldungen werden in begrenzter Sicherheitsprotokollierung ohne preisgegebene Identitäten behandelt. Inhaber/berechtigte Admins lesen die Personalverwaltungshistorie ihrer Firma. Mitarbeiter erhalten eine gesondert gefilterte Ansicht ihrer Zugangs-/Passwortereignisse, keine internen Adminnotizen. Audit ist kein Ersatz für spätere strukturierte Lohn-/Zeit-/Urlaubsversionen.

## Oberflächen und Verbindungen in Schritt 1

- Firmen-Web / Personal: Mitarbeiterliste, Anlage mit Pflichtfeldern Firma (aus Sitzung), Vorname/Nachname, optional Beschäftigungsdaten; Detailansicht für Profil, Beschäftigung, Zugang und Verlauf. Separate Zugangsausgabe mit Firmencode, Personal-ID und gültigem Passwort ohne Ablaufdatum; freiwillige Änderung klar anbieten. Kein automatisch versendetes Passwort.
- Inhaber: Personalrechte je vorhandenem Firmenadmin verwalten. Einladungen neuer Firmenadmins sind nicht stillschweigend Teil der Mitarbeiteranlage.
- Mobile: Firmenauswahl, Login und direkter Zugang zu Heute, Profil und Zugang/Sitzungen; Passwortwechsel jederzeit freiwillig. Bereiche Zeit, Urlaub und Lohn werden erst mit tatsächlicher Backend-Funktion freigeschaltet und nicht als fertig simuliert. Original-Logo und bestehende violett-weiße Gestaltung bleiben Grundlage.
- Superadmin: Firmenübersicht ergänzt um aggregierte Mitarbeiterzahlen; Firma sperren unterbindet mobile Fachaktionen. Zugriff auf persönliche Lohn-/Nachweisdaten folgt nicht allein aus der Plattformrolle.
- Die Plattformzählung erhält eine eigens beschränkte Aggregatabfrage/Funktion mit geprüftem Superadminkontext, festem Suchpfad und ausschließlich Firmen-ID sowie Statusanzahlen als Rückgabe. Sie erteilt keine allgemeinen SELECT-Rechte auf Personalprofile; Mitarbeiter-IDs und Namen sind kein Teil der Rückgabe.
- API: eigenes Personalmodul und separate mobile Authentifizierungsendpunkte. Mitarbeiter- und Firmenoberfläche benutzen dieselben geprüften Personal-Anwendungsfälle mit unterschiedlichen Feld-/Aktionsrechten. Spätere KI-Agenten benutzen dieselben Berechtigungsprüfungen, keinen direkten Datenbankzugriff.
- Mobile-Gerätetest: API-Adresse muss vom Handy erreichbar sein. Die bisherige 127.0.0.1-Bindung ist nur auf dem Entwicklungsrechner erreichbar. Eine lokale Geräteverbindung wird gezielt eingerichtet und getestet; keine öffentliche Bereitstellung oder Lockerung der Firmenregistrierungsregeln als Nebeneffekt.

## Geplante Abnahme für Schritt 1

1. Zwei Firmen können beide Personal-ID 100000 besitzen; keine Verwechslung oder fremde Daten über Login, ID-Parameter, Datei-/Folgemodule oder manipulierte Firmenangaben.
2. Zwei gleichzeitige Anlagen in derselben Firma erhalten verschiedene Nummern. Wiederholung desselben Formularauftrags liefert dieselbe Anlage. 999999 ist möglich; danach kontrollierte Erschöpfung.
3. Erstellung ohne E-Mail, Passwortausgabe, wiederholte Anmeldung auch nach 72 Stunden ohne Passwortwechsel, freiwillige Änderung, Reset, Gerätewiderruf und erneute Anmeldung sind vollständig getestet. Eine abgelaufene Sitzung erzwingt nur eine erneute Anmeldung, keinen Passwortwechsel.
4. Profilbearbeitung kann weder Personalnummer noch Rolle, Firma, Mitgliedschaft, Passwort-Hash oder Verwaltungsrechte überschreiben.
5. Firmen-/Benutzer-/Personalsperren, Mitgliedschaftsentzug und Archivierung beenden sofort die mobile Berechtigung. Admin-Webzugang und Mitarbeiterzugang werden korrekt getrennt.
6. Bestehende Firmenregistrierung, Plattformanmeldung, Einladungen und eigene Passwortwechsel funktionieren nach optionalen users-Feldern weiter. Kein bestehendes Konto wird zurückgesetzt.
7. Eingeschränkte DB-Rolle und RLS verhindern fremde Firmenzugriffe und Transaktionskontext-Lecks. Protokolle enthalten keine Geheimnisse. Empfindliche Zugangsausgaben sind nicht cachebar.
8. Android und iOS: Tastatur, Passwort-Auge, Fehlermeldungen, Neustart/Sitzungsspeicher, Logout und Netzwerkverlust testen. Erfolgreicher JavaScript-Build ersetzt keinen tatsächlichen Gerätetest.

9. Nach der Rollenmigration existieren nur ADMIN und EMPLOYEE als Firmenrollen. Alte Inhaberkonten können sich weiter anmelden, bestehende Firmenregistrierungen lassen sich bestätigen; Admin-Token erhalten keinen Plattformzugang, Mitarbeiter-Token keinen Admin-Dashboardzugang. Der letzte aktive Admin und die Eigentümerzuordnung bleiben bei parallelen Änderungen geschützt.
10. Vollzeit, Teilzeit, Minijob, Praktikum, Ausbildung und Werkstudent werden getrennt gespeichert. Wochen-/Monatsstunden, ungültige Werte, datierte Vertragsänderungen und Überschneidungen sind geprüft. Die spätere Projekt-/Bereichszuordnung und Stundenberechnung erhalten eigene Abnahmen in Schritt 2.

## Bestätigte Entscheidung

Die nachfolgende Freigabe für Schritt 1 wurde nach Vorstellung der überarbeiteten Regeln mit „weiter“ erteilt. Migration 0003 wurde am 06.11.2026 nach erfolgreichen Integrationstests lokal angewendet. Weitere Fachschritte sind damit noch nicht zur Datenbankumsetzung freigegeben.

Freigabe für Schritt 1: die drei beschriebenen Bestandsänderungen und sieben neuen Tabellen samt Regeln, sechsstelliger ID je Firma plus gemerktem Firmencode, dauerhaft gültigem, freiwillig änderbarem Passwort und Rechteverteilung. Die nachfolgenden Fachschritte bleiben Teil des Auftrags, benötigen aber vor ihren eigenen Datenbankänderungen eine entsprechende Tabellenfreigabe. Die Lohnfunktion wird entsprechend der ausdrücklichen Präzisierung manuell durch Firmenadmins gepflegt.

Gegenüber der zuvor vorgelegten Fassung neu zur Datenprüfung: Umstellung vorhandener OWNER-Mitgliedschaften auf ADMIN mit expliziter Eigentümerzuordnung in companies; Wegfall von Pflichtwechsel und Ablaufdatum aus employee_credentials sowie der Aktivierungssitzung; Beschäftigungsarten einschließlich Praktikum/Ausbildung/Werkstudent und Pflichtfelder hours_basis/target_minutes in employment_contracts. Die fachliche Projekt-/Bereichszuordnung ist als beauftragte Anforderung für Schritt 2 festgehalten, aber noch keine pauschale Freigabe unbekannter Tabellen.

Quelle für den Hinweis zu strafrechtlichen Daten: [DSGVO, insbesondere Artikel 10, EUR-Lex](https://eur-lex.europa.eu/legal-content/DE-EN/TXT/?from=de&uri=CELEX%3A32016R0679). Die Tabelle ersetzt keine Prüfung des konkreten zulässigen Verarbeitungszwecks eines Betriebs.
