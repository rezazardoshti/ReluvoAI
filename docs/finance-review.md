# Finanzen: Daten- und API-Entwurf

Stand: 24.11.2026. Status: vom Product Owner am 24.11.2026 ausdrücklich freigegeben.
Verantwortliches Modul: Finance. Die erste Ausbaustufe umfasst Einkaufsbelege und Verkaufsrechnungen.
Die vorbereitete Oberfläche ist vor der Freigabe eine klar gekennzeichnete, lokale Vorschau.
Personalabrechnung und Tagesumsatz erhalten eigene, spätere Datenentwürfe; keine Lohnberechnung, Kassenführung, Bankanbindung oder externen KI-Aufrufe in dieser Freigabe.

## Gemeinsame Regeln für alle zehn vorgeschlagenen Tabellen

- Jede Tabelle: id UUID Primärschlüssel (serverseitig), company_id UUID Pflicht-Fremdschlüssel zu companies, created_at timestamptz Pflicht mit now().
- Alle Beziehungen innerhalb des Moduls sind über (company_id, id) abgesichert, nicht nur über eine Objekt-ID. UNIQUE(company_id,id) dort, wo zusammengesetzte Fremdschlüssel darauf zeigen.
- FORCE ROW LEVEL SECURITY, fehlender authentifizierter Kontext verweigert Zugriff. Aktive Firmenadmins nur innerhalb ihrer Firma. Mitarbeiter in dieser Stufe keine Finanz-Leserechte. Superadmin zunächst nur geschützte technische Zustandsinformationen und protokollierte Aktivitäten, keine Beleginhalte/IBANs/Gehaltsdaten und keine Bearbeitung.
- company_id, Finanzereignisse und finalisierte Geschäftsdaten können nicht durch normale Änderungen umgehängt werden. Keine automatische firmenübergreifende Zusammenführung.
- Fremdschlüssel grundsätzlich ON DELETE RESTRICT, keine unbemerkte Löschung von Finanzunterlagen. Bestehende Firmenlöschvorschau zählt die Finanzbeziehungen; Löschvorgang blockiert bei aufbewahrungspflichtigen Daten.
- Kontrollierte Entwurfs-/Uploadbereinigung ist getrennt von endgültiger Geschäftsbeleglöschung; kein neuer allgemeiner Löschknopf für finale Rechnungen.
- Beträge numeric(18,2), Währung zunächst EUR char(3), niemals float. Mengen numeric(14,4), Prozentsätze numeric(7,4). Eingabe als Dezimalzeichenketten; Obergrenzen, Rundungsregeln und Summen serverseitig prüfen.
- Fachdatum (date), Erfassung, Bearbeitung und Finalisierung (timestamptz) sind getrennt. Datumseingabe streng ISO, Anzeige deutsch. Zeitzone aus Firmenprofil für Tagesgrenzen.
- Veränderbare Stammdaten und Entwürfe: version integer Pflicht, Vorgabe 1; UPDATE nur mit erwarteter Version, sonst 409.
- Keine KI-Zugriffe oder Trainingszwecke automatisch freigeben. Belegtext ist untrusted data, keine Befehlsquelle.
- Vor Umsetzung Sicherung der bestehenden Datenbank; Migration zunächst lokal prüfen. Keine Änderung vorhandener Geschäftsdatensätze zur Erzeugung von Beispielzahlen.
- Indizes beginnen mit company_id; Filter mit Datum/Status und stabiler ID. Keine vollständigen Beleginhalte in Logs.

## 1. finance_contacts

Zweck: Lieferanten/Kunden mehrfach verwenden, pro Firma getrennt. Firmenadmin erstellt/ändert/archiviert; keine Mitarbeiterrechte.

| Feld                                                                                                                                                                                                     | Typ, Pflicht/Vorgabe        | Bedeutung                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ---------------------------------------------------------- |
| display_name                                                                                                                                                                                             | varchar(200), Pflicht       | Name                                                       |
| role                                                                                                                                                                                                     | text, Pflicht               | supplier, customer, both                                   |
| address                                                                                                                                                                                                  | jsonb, Pflicht, {}          | Validierte Anschrift: Straße, Zusatz, PLZ, Ort, Ländercode |
| email                                                                                                                                                                                                    | varchar(254), optional      | Normalisierte Kontaktadresse, keine Personenidentität      |
| vat_id                                                                                                                                                                                                   | varchar(32), optional       | Steuerkennung                                              |
| archived_at                                                                                                                                                                                              | timestamptz, optional       | Nicht mehr zur Neuauswahl anbieten                         |
| updated_at, version                                                                                                                                                                                      | timestamptz/integ., Pflicht | Konfliktschutz                                             |
| Gemeinsame Felder gelten zusätzlich. Index(company_id,archived_at,display_name,id). Keine Eindeutigkeit allein auf Namen/E-Mail; mehrere legitime Geschäftspartner können gleiche Kontaktdaten besitzen. |
| Kontaktänderungen ändern niemals den Empfängersnapshot einer bereits finalisierten Rechnung. Referenzierte Kontakte nur archivieren.                                                                     |

## 2. finance_documents

Zweck: Belege/Rechnungen mit fachlichem und Zahlungsstatus; Admin schreibt, technische Supportansicht ohne Inhalte.

| Feld                                                                                                                                                                                                                                                                 | Typ, Pflicht/Vorgabe                   | Bedeutung                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| direction                                                                                                                                                                                                                                                            | text, Pflicht                          | purchase oder sale                                                                                     |
| document_kind                                                                                                                                                                                                                                                        | text, Pflicht, invoice                 | invoice oder credit_note                                                                               |
| state                                                                                                                                                                                                                                                                | text, Pflicht, draft                   | draft, review, finalized, cancelled                                                                    |
| contact_id                                                                                                                                                                                                                                                           | UUID, optional im Entwurf              | Firmengebundener Kontakt, bei Finalisierung prüfen                                                     |
| project_id                                                                                                                                                                                                                                                           | UUID, optional                         | Projekt derselben Firma; kein automatischer Kostennachweis                                             |
| corrects_document_id                                                                                                                                                                                                                                                 | UUID, optional                         | Korrekturbezug derselben Firma, Richtung/Währung prüfen                                                |
| invoice_number                                                                                                                                                                                                                                                       | varchar(100), optional im Entwurf      | Externe Belegnummer oder atomar zugeteilte Verkaufsnummer                                              |
| issued_on, service_from, service_to, due_on                                                                                                                                                                                                                          | date, optional im Entwurf              | Rechnungs-/Leistungs-/Fälligkeitsdatum, gültige Reihenfolge                                            |
| currency                                                                                                                                                                                                                                                             | char(3), Pflicht, EUR                  | Währung                                                                                                |
| issuer_snapshot, recipient_snapshot                                                                                                                                                                                                                                  | jsonb, optional im Entwurf             | Validierter Snapshot von Name, Anschrift, Kontakt/Steuerangaben                                        |
| net_amount, tax_amount, gross_amount                                                                                                                                                                                                                                 | numeric(18,2), optional im Entwurf     | Geprüfte Summe der Positionen, kein Unbekannt=0                                                        |
| tax_treatment                                                                                                                                                                                                                                                        | text, optional im Entwurf              | Standard, Kleinunternehmer, steuerfrei, Reverse Charge; nur fachlich implementierte Fälle freischalten |
| note                                                                                                                                                                                                                                                                 | text, optional, max 4000 Zeichen       | Sachlicher Hinweis                                                                                     |
| created_by_user_id, updated_by_user_id                                                                                                                                                                                                                               | UUID, Pflicht                          | Handelnder Nutzer                                                                                      |
| updated_at, finalized_at, cancelled_at                                                                                                                                                                                                                               | timestamptz, Pflicht/optional/optional | Lebenszyklus                                                                                           |
| version                                                                                                                                                                                                                                                              | integer, Pflicht, 1                    | Konfliktschutz                                                                                         |
| Gemeinsame Felder gelten zusätzlich. CHECK Enddatum>=Startdatum, Netto+Steuer=Brutto bei bekannten Beträgen, Nichtnegativbeträge mit document_kind für Vorzeichen der Auswertung.                                                                                    |
| Teil-UNIQUE(company_id,invoice_number) für finalisierte Verkaufsbelege mit getrennt definiertem Nummernkreis, Nummer nie wiederverwenden. Einkäufe: potenzielle Dublette aus Kontakt/Nummer/Datum/Betrag anzeigen, nicht pauschal unterschiedliche Belege verbieten. |
| Indizes(company_id,direction,issued_on,id), (company_id,state,updated_at,id), (company_id,contact_id).                                                                                                                                                               |
| Zahlungsstatus wird aus aktiven Zuordnungen berechnet, nicht unabhängig editierbar gespeichert. Finalisierte Belege unveränderlich, Korrekturen über referenzierte Dokumente/Ereignisse.                                                                             |

## 3. finance_document_lines

Zweck: Positionen für exakte Berechnung und spätere Produkt-/Leistungsanalysen.

| Feld                                                                                                                                                                                                                               | Typ, Pflicht/Vorgabe   | Bedeutung                                                   |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ----------------------------------------------------------- |
| document_id                                                                                                                                                                                                                        | UUID, Pflicht          | Beleg derselben Firma                                       |
| position                                                                                                                                                                                                                           | integer, Pflicht       | Reihenfolge, >=1                                            |
| description                                                                                                                                                                                                                        | varchar(500), Pflicht  | Leistung/Artikel                                            |
| quantity                                                                                                                                                                                                                           | numeric(14,4), Pflicht | >0, kein Standardwert für unbekannte OCR-Menge              |
| unit                                                                                                                                                                                                                               | varchar(30), Pflicht   | Stück, Stunden usw.                                         |
| unit_net_price                                                                                                                                                                                                                     | numeric(18,2), Pflicht | Einzelpreis                                                 |
| tax_rate                                                                                                                                                                                                                           | numeric(7,4), Pflicht  | Validierter Prozentsatz passend zur steuerlichen Behandlung |
| net_amount, tax_amount, gross_amount                                                                                                                                                                                               | numeric(18,2), Pflicht | Serverseitig berechnet                                      |
| category                                                                                                                                                                                                                           | varchar(100), optional | Vom Admin bestätigte Kategorie                              |
| Gemeinsame Felder gelten zusätzlich. UNIQUE(company_id,document_id,position). Fremdschlüssel zum Beleg und Änderungen nur bei Entwurf/Prüfung. Positionen bei Entwurfsänderungen transaktional ersetzen, Finalisierung sperrt sie. |

## 4. finance_attachments

Zweck: Geschützte Originaldateien und erzeugte Rechnungsdateien, nicht öffentlich erreichbar.

| Feld                                                                                                                                                                                                                                                                                            | Typ, Pflicht/Vorgabe  | Bedeutung                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------ |
| document_id                                                                                                                                                                                                                                                                                     | UUID, Pflicht         | Beleg derselben Firma                                              |
| original_name                                                                                                                                                                                                                                                                                   | varchar(255), Pflicht | Bereinigter Anzeigename                                            |
| media_type                                                                                                                                                                                                                                                                                      | varchar(150), Pflicht | Tatsächlich geprüfter Dateityp                                     |
| byte_size                                                                                                                                                                                                                                                                                       | integer, Pflicht      | Begrenzung zunächst 15 MB je Datei                                 |
| sha256                                                                                                                                                                                                                                                                                          | char(64), Pflicht     | Prüfsumme zur Integrität/Dublettenwarnung                          |
| content                                                                                                                                                                                                                                                                                         | bytea, Pflicht        | Lokal geschützte Speicherung entsprechend bestehendem Dateikonzept |
| purpose                                                                                                                                                                                                                                                                                         | text, Pflicht         | original, generated_pdf, structured_invoice                        |
| uploaded_by_user_id                                                                                                                                                                                                                                                                             | UUID, Pflicht         | Hochladender                                                       |
| Gemeinsame Felder gelten zusätzlich. Index(company_id,document_id,id), (company_id,sha256). Kein globaler Hash-Dublettenhinweis zwischen Firmen. PDF, JPEG, PNG, WebP, DOCX und XML nur mit Größen-/Typprüfung, sicheren Parsern ohne Makro-/Skriptausführung; endgültige Liste im API-Vertrag. |
| Zugriff nur nach Firmen-/Rollenprüfung; niemals beliebige Serverpfade/URLs abrufen. Ausgeben mit sicherem Content-Type/Disposition. Original nach Übernahme unveränderlich, ungeprüfte Inhalte nicht direkt als HTML ausführen.                                                                 |

## 5. finance_payments

Zweck: Tatsächliche Zahlungen getrennt von Rechnungen erfassen; keine Überweisung auslösen.

| Feld                                                                                                                                                                                                                                                                                                        | Typ, Pflicht/Vorgabe                          | Bedeutung                                  |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------ |
| direction                                                                                                                                                                                                                                                                                                   | text, Pflicht                                 | incoming/outgoing                          |
| amount                                                                                                                                                                                                                                                                                                      | numeric(18,2), Pflicht                        | >0                                         |
| currency                                                                                                                                                                                                                                                                                                    | char(3), Pflicht, EUR                         | Währung                                    |
| paid_on                                                                                                                                                                                                                                                                                                     | date, Pflicht                                 | Zahlungsdatum                              |
| method                                                                                                                                                                                                                                                                                                      | text, Pflicht                                 | bank, card, cash, other                    |
| reference                                                                                                                                                                                                                                                                                                   | varchar(250), optional                        | Zweck/Referenz                             |
| external_source, external_reference                                                                                                                                                                                                                                                                         | varchar(100)/varchar(200), optional gemeinsam | Spätere externe Importkennung              |
| created_by_user_id                                                                                                                                                                                                                                                                                          | UUID, Pflicht                                 | Erfassender                                |
| reversed_at, reversed_by_user_id, reversal_reason                                                                                                                                                                                                                                                           | timestamptz/UUID/text, optional gemeinsam     | Nachvollziehbare Stornierung statt Löschen |
| Gemeinsame Felder gelten zusätzlich. Teil-UNIQUE(company_id,external_source,external_reference) bei Import. Index(company_id,paid_on,id). Zahlung nicht nachträglich umschreiben, bei Fehlern stornieren/neu erfassen; Grundpflicht. Cash hier kennzeichnet Zahlungsart, ersetzt keine Kassendokumentation. |

## 6. finance_payment_allocations

Zweck: Teilzahlungen und Sammelzahlungen korrekt verteilen.

| Feld                                                                                                                                                                                                                                                                               | Typ, Pflicht/Vorgabe                 | Bedeutung                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ------------------------------------ |
| payment_id, document_id                                                                                                                                                                                                                                                            | UUID, Pflicht                        | Zahlung und Rechnung derselben Firma |
| amount                                                                                                                                                                                                                                                                             | numeric(18,2), Pflicht               | Positiver zugeordneter Betrag        |
| created_by_user_id                                                                                                                                                                                                                                                                 | UUID, Pflicht                        | Zuordnender                          |
| reversed_at, reversal_reason                                                                                                                                                                                                                                                       | timestamptz/text, optional gemeinsam | Korrektur einer Zuordnung            |
| Gemeinsame Felder gelten zusätzlich. Indizes(company_id,payment_id), (company_id,document_id).                                                                                                                                                                                     |
| Transaktionale Sperren auf Zahlung/Beleg; aktive Zuordnungen dürfen Zahlung und offenen Belegbetrag nicht überschreiten. Währung und Zahlungsrichtung zu document_kind/direction passend prüfen. Überzahlungen bleiben unzugeordnet, nicht als negativer offener Betrag verbergen. |

## 7. finance_events

Zweck: Fachliche Historie und spätere zeitpunktgerechte Analysen, nicht zur Ausführung beliebiger Befehle.

| Feld                                                                                                                                                         | Typ, Pflicht/Vorgabe              | Bedeutung                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- | --------------------------------------------------------------------------------------- |
| entity_type, entity_id                                                                                                                                       | text/UUID, Pflicht                | Validierte Quelle innerhalb derselben Firma                                             |
| action                                                                                                                                                       | varchar(80), Pflicht              | Definierte Aktion wie document_finalized                                                |
| actor_user_id                                                                                                                                                | UUID, optional bei Systemereignis | Handelnder                                                                              |
| source                                                                                                                                                       | text, Pflicht                     | manual, import, extraction, system                                                      |
| occurred_at, recorded_at                                                                                                                                     | timestamptz, Pflicht              | Ereigniszeit und Kenntniszeit                                                           |
| entity_version                                                                                                                                               | integer, optional                 | Version des Bezugs                                                                      |
| details                                                                                                                                                      | jsonb, Pflicht, {}                | Validierte minimale Änderungen/Metadaten; keine vollständigen Dateien oder Zugangsdaten |
| event_schema_version                                                                                                                                         | integer, Pflicht, 1               | Evolvierbare Ereignisbedeutung                                                          |
| Gemeinsame Felder gelten zusätzlich. Append-only, keine Admin-Bearbeitung. Index(company_id,recorded_at,id), (company_id,entity_type,entity_id,recorded_at). |
| Polymorpher Bezug serverseitig prüfen; keine Aufbewahrungspflichten durch generisches Kaskadenlöschen umgehen.                                               |

## 8. finance_number_series

Zweck: Rechnungsnummern erst bei Finalisierung atomar zuweisen.

| Feld                                                                                                                                                                                                                           | Typ, Pflicht/Vorgabe         | Bedeutung                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- | ----------------------------------------------- |
| series_key                                                                                                                                                                                                                     | varchar(40), Pflicht         | invoice/credit_note, gültige festgelegte Kreise |
| year                                                                                                                                                                                                                           | smallint, Pflicht            | Geschäftsjahr                                   |
| prefix                                                                                                                                                                                                                         | varchar(30), Pflicht         | Bestätigtes Nummernformat                       |
| next_value                                                                                                                                                                                                                     | bigint, Pflicht, 1           | Nächste Nummer, >0                              |
| version, updated_at                                                                                                                                                                                                            | integer/timestamptz, Pflicht | Konfliktschutz                                  |
| Gemeinsame Felder gelten zusätzlich. UNIQUE(company_id,series_key,year). Zeilensperre und Finalisierung im selben Commit, Nummern bei Storno nicht wiederverwenden. Admin kann vorhandene Nummern nicht beliebig zurücksetzen. |

## 9. finance_extractions

Zweck: Erkennungsvorschläge mit Herkunft, Unsicherheit und menschlicher Prüfung.

| Feld                                                                                                                                                                                                                                                                  | Typ, Pflicht/Vorgabe                 | Bedeutung                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | -------------------------------------------------------------------------- |
| attachment_id                                                                                                                                                                                                                                                         | UUID, Pflicht                        | Firmengebundene Quelldatei                                                 |
| state                                                                                                                                                                                                                                                                 | text, Pflicht, queued                | queued, running, review, accepted, failed                                  |
| engine, model_version, parser_version                                                                                                                                                                                                                                 | varchar(100), optional bis Start     | Konkreter Auswerter                                                        |
| proposed_fields                                                                                                                                                                                                                                                       | jsonb, Pflicht, {}                   | Schema-validierte Vorschläge; keine automatisch bestätigten Geschäftsdaten |
| field_evidence                                                                                                                                                                                                                                                        | jsonb, Pflicht, {}                   | Quellseite/Textstelle, soweit verfügbar; Unsicherheit nicht erfinden       |
| reviewed_fields                                                                                                                                                                                                                                                       | jsonb, optional                      | Bestätigte/korrigierte Werte                                               |
| reviewed_by_user_id, reviewed_at                                                                                                                                                                                                                                      | UUID/timestamptz, optional gemeinsam | Menschliche Prüfung                                                        |
| started_at, finished_at                                                                                                                                                                                                                                               | timestamptz, optional                | Verarbeitung                                                               |
| error_code                                                                                                                                                                                                                                                            | varchar(80), optional                | Sicherer Fehlercode, keine privaten Texte in Logs                          |
| attempt, version                                                                                                                                                                                                                                                      | integer, Pflicht, 0/1                | Wiederholung/Konfliktschutz                                                |
| Gemeinsame Felder gelten zusätzlich. Index(company_id,state,created_at,id), (company_id,attachment_id).                                                                                                                                                               |
| Vorhandene PDF-Texte/DOCX-Text/strukturierte XML-Daten direkt lesen; Bild-OCR nur bei Bedarf. Keine externen Provider oder lokalen Modelle durch diese Tabellenfreigabe installieren/aufrufen. Dafür folgt der konkrete Betriebsentwurf samt Ressourcen und Lizenzen. |

## 10. finance_requests

Zweck: Wiederholte Schreibanfragen erzeugen keine doppelten Rechnungen/Zahlungen.

| Feld                                                                                                                                                                                                                                                                                                                      | Typ, Pflicht/Vorgabe | Bedeutung                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ------------------------------------------- |
| actor_user_id                                                                                                                                                                                                                                                                                                             | UUID, Pflicht        | Sitzungseigentümer                          |
| operation                                                                                                                                                                                                                                                                                                                 | varchar(80), Pflicht | Definierter Schreibvorgang                  |
| request_key                                                                                                                                                                                                                                                                                                               | UUID, Pflicht        | Vom Client erzeugter Wiederholungsschlüssel |
| payload_hash                                                                                                                                                                                                                                                                                                              | char(64), Pflicht    | Hash kanonischer geprüfter Nutzdaten        |
| result_entity_type, result_entity_id                                                                                                                                                                                                                                                                                      | text/UUID, Pflicht   | Erfolgreich erstelltes Ergebnis             |
| response_version                                                                                                                                                                                                                                                                                                          | integer, Pflicht, 1  | Ergebnisvertrag                             |
| expires_at                                                                                                                                                                                                                                                                                                                | timestamptz, Pflicht | Begrenzte Aufbewahrung zunächst 30 Tage     |
| Gemeinsame Felder gelten zusätzlich. UNIQUE(company_id,actor_user_id,operation,request_key). Gleicher Schlüssel mit anderem Inhalt: 409. Geschäftsoperation und Schlüssel im selben Commit, nur minimaler Ergebnisverweis. Langfristige Import-Deduplizierung zusätzlich über Fachschlüssel, nicht nur 30-Tage-Schlüssel. |

## API-Vertrag, vorgeschlagen

Basis /v1/company/companies/:companyId/finance. Bestehende Cookie-/CSRF-/Origin-Prüfung und aktive Firmenadminrolle verwenden.

- GET /documents?direction=&state=&paymentStatus=&from=&to=&q=&after=&limit= : stabile Cursor, maximal 50, Standard 25.
- POST /documents : leerer/ausgefüllter Entwurf, Idempotency-Key Pflicht; kein Zahlungs-/Finalisierungsnebeneffekt.
- GET/PATCH /documents/:id : versionsgebunden, keine Finaldaten überschreiben.
- POST /documents/:id/attachments : geschützter Multipart-Upload, geprüfte Grenzen; keine Datei-URL vom Client abrufen.
- GET /attachments/:id/content : geschützter Download; Original erhalten.
- POST /attachments/:id/extraction : Auftrag, erst mit eingerichtetem Parser verfügbar; ansonsten eindeutiger 503-Zustand.
- GET /extractions/:id; POST /extractions/:id/accept : erwartete Version, explizit bestätigte Felder.
- POST /documents/:id/finalize : Pflichtangaben, Steuermodus, Positionen, Summen, Belegnummer, Aussteller-/Empfängersnapshot prüfen; Nummer atomar.
- POST /documents/:id/corrections : fachlich verknüpfter Korrekturentwurf; keine finale Rechnung löschen.
- POST /payments; POST /payments/:id/allocations; POST /payments/:id/reverse : idempotent, Grund und Version passend prüfen.
- GET/POST/PATCH /contacts : firmenbezogen; Archivierung statt verstecktem Löschen.
- GET /events : rollenbezogene minimalisierte Historie.
- Superadmin: eigene /v1/platform/companies/:id/finance/support mit rein technischen Fehler-/Verarbeitungszuständen und redigierten Ereignissen; noch keine Kundendokumente oder Bearbeitung.
  Datentypen: UUIDs, ISO-Datumszeichenketten, Geld/Mengen als Dezimalzeichenketten, enum-Werte versioniert, keine Float-Geldwerte. 400 Eingabe, 401 Sitzung, 403 Rechte, 404 nicht zugreifbare Quelle, 409 Version/Idempotenz, 413 Uploadgröße, 415 Dateityp, 503 Verarbeitung nicht eingerichtet.
  Keine Änderung der Rollen/Leserechte anderer Module. Keine öffentlichen Beleglinks.

## Analytics und spätere Ausbaustufen

- Finanztransaktionen und berechnete Auswertungen trennen, Kennzahlen mit Definition und Versionsstand.
- Zahlungseingang ist nicht Rechnungsumsatz; Kassenimporte nicht zusätzlich als Rechnungsumsatz zählen.
- Keine Erlös-/Gewinnkennzahl ohne geklärten Zeitraum, Steuerbezug und vollständig zugeordnete Kosten.
- Analytische Leseschicht später gesondert freigeben; operative Abfragen begrenzen.
- Historische Trainingsdaten nur mit tatsächlich zum Vorhersagezeitpunkt bekannten Informationen, keine spätere Korrektur als damaliges Wissen behandeln.
- Mitarbeiter-Gehaltsunterlagen, Lohnvorbereitung und Kassenimporte brauchen eigene Tabellen-/Rechtefreigaben und konkrete Integrationspartner. Kein vollwertiges Lohnmeldeverfahren, keine zertifizierte Verkaufskasse und keine Steuermeldung in dieser Stufe.
- E-Rechnungsvalidierung/-generierung, Rechnungsfinalisierung und Aufbewahrung müssen vor Produktivfreigabe fachlich gegen die tatsächlich unterstützten Fälle geprüft sein. Noch kein Versprechen gesetzlicher Vollständigkeit.

## Umsetzung in der ersten lieferbaren Stufe

Gesicherte Einkaufs-/Verkaufsentwürfe, Positionen, Dateiablage, Konfliktschutz und redigierte Supportzustände.
Die Tabellen für Zahlung, Zuordnung, Nummern und Erkennung werden wie freigegeben angelegt, aber Schreibzugriffe durch Sperrtrigger/fehlende Rollenrechte geschlossen gehalten, bis die jeweiligen vollständigen Abläufe geprüft sind. Auch die Finalisierung bleibt bis zur geprüften Rechnungs-/E-Rechnungs-Ausgabe gesperrt. Das ist ein technischer Ausbauschritt, keine fertige Buchhaltungs-/Lohn-/Kassenlösung.

## Historischer Stand der ersten Ausbaustufe vom 24.11.2026

- Sicherung vor Änderung: .local/reluvoai-before-0031-finance-1795525528244.dump, 10.751.926 Bytes.
- Migration 0031: zehn freigegebene Tabellen, firmenbezogenes RLS, unveränderliche Historie, gesperrte noch nicht unterstützte Finanzvorgänge.
- Migration 0032: redigierte Support-Metadaten, Finanzzahlen in der bestehenden Firmenlöschvorschau; Firmenlöschung bei vorhandenen Finanzbeziehungen gesperrt.
- GET /documents und /documents/:id; POST /documents mit Idempotency-Key; PATCH /documents/:id mit Version; POST /documents/:id/attachments mit Version und Idempotency-Key; GET /attachments/:id/content.
- Maximal 25 Standard-/50 API-Belege pro Seite, stabile Cursor, Suche, Monat/Zeitraum, Status. Eingaben mit fehlenden Beträgen werden als unbekannt gespeichert, nicht als Null.
- Originale bis 15 MB: PDF, JPEG, PNG, WebP, DOCX. Typ-/Signaturprüfung, Bildgrenzen, ZIP-Verzeichnisprüfung für DOCX, keine Makro-/HTML-Ausführung; sichere Downloads. Das ersetzt noch keinen Malware-Scanner oder eine fachliche PDF/E-Rechnungsvalidierung.
- Rechnungsentwürfe in EUR, 0/7/19-Prozent-Positionen, Mengen bis vier und Geld bis zwei Nachkommastellen. Positionsnetto und Steuer je Position kaufmännisch runden; aggregierte Summen immer serverseitig.
- Admin: Einkäufe/Verkäufe mit Erfassungsdialog, Bearbeitung, Details, Anhängen und 5-Sekunden-Erfolgsmeldung. Kontaktname im Entwurfssnapshot; Kontaktverwaltung/Adresse werden mit der Rechnungsfertigstellung ergänzt.
- Superadmin: technische Verfügbarkeit, Beleganzahl und redigierte Aktivitäten; keine Belegtexte/-dateien, keine Bearbeitung.
- Mitarbeiter-App unverändert, noch keine Finanz- oder Gehaltsrechte freigeschaltet.
- Automatische Erkennung, Rechnungsfinalisierung/-versand, strukturierte E-Rechnungen, Kontaktverwaltung und Zahlungen sind noch nicht implementiert. Keine KI-Pakete, Provider oder Modelle installiert/aufgerufen. Keine automatische Buchung oder steuerliche Meldung.
- Personalabrechnung und Tagesumsatz als klar gekennzeichnete vorbereitete Bereiche; keine erfundenen Daten, kein fertiges Lohn-/Kassenmodul behauptet.

### Prüfungen

Backend-/Web-Typechecks; lokaler API-Build.
apps/api/scripts/test-finance.mjs prüft echte Schreibabläufe mit eingeschränkter Datenbankrolle und vollständigem ROLLBACK: exakte Rundung, unbekannte Summen, Eingabe-/Dateifehler, Idempotenz, Versionskonflikt, Dateiablage, Firmengrenzen/RLS, unveränderliche Historie, geschützte Supportdaten und Finanz-Löschvorschau.
.local/check-finance-live.cjs prüft beide laufenden APIs mit einer anschließend entfernten synthetischen Sitzung, einschließlich Rechte-/Origin-Prüfung und Vite-Importen. Keine neuen Geschäftsbelege.
.local/check-finance-ui.cjs nutzt einen isolierten Headless-Browser und ausschließlich synthetische, im Browser eingesetzte Anzeigedaten; keine Produktiv-/Echtdaten oder Geschäftsschreibzugriffe. Desktop und 390px, Dialog, Positionen und Überlauf geprüft; Bilder .local/finance-desktop.png und .local/finance-mobile-dialog.png.

## Freischaltung der freigegebenen Abläufe

Am 24.11.2026 nach Sichtung der ersten Oberfläche ausdrücklich beauftragt: weiterbauen und aktivieren.
Migration 0033 aktiviert die schon vorgestellten Kontakt-, Prüf-, Nummern-, Zahlungs- und Erkennungsabläufe innerhalb der zehn freigegebenen Tabellen. Keine zusätzlichen Tabellen/Spalten und keine Mitarbeiter- oder Superadmin-Inhaltsrechte.
Vor Anwendung erneut sichern. Eingangsbelege nur mit Original, vollständigen Positionen und expliziter Bestätigung festschreiben. Verkaufsrechnungen nur mit vollständigen Adress-/Steuerdaten und bestandener lokaler XML-Validierung ausstellen. Zahlungen nur bis zum offenen Betrag zuordnen, mit eigener Idempotenz und nachvollziehbarer Stornierung. OCR-/Textvorschläge niemals automatisch übernehmen.

Die konkrete Anwendung von Migration 0033 wurde nach der gesonderten Freigabefrage ausdrücklich mit „Ja, diese Freischaltung anwenden“ genehmigt. Sicherung: .local/reluvoai-before-0033-finance-activation-1795534216531.dump (10.821.972 Bytes).

## Aktuell aktivierte Ausbaustufe vom 24.11.2026

Die folgenden Angaben ersetzen die früheren Einschränkungen zu gesperrten Finanzabläufen:

- Migration 0033 nach eigener Zustimmung angewendet. Korrekturmigration 0034 nach eigener Zustimmung angewendet; keine neuen Tabellen oder Spalten und keine erweiterten Mitarbeiter-/Superadmin-Inhaltsrechte.
- Eingangsbelege mit Originalanhang, vollständigen Positionen, Lieferantenangaben und ausdrücklicher Bestätigung festschreiben.
- Verkaufsrechnungen für deutsche Anschriften, EUR, deutsche USt-IdNr., 7/19 Prozent, vollständige Empfänger-/Kontakt-/Bankdaten und Leistungszeitraum ausstellen. Eindeutige transaktionale Rechnungsnummern. PDF und UBL-XRechnung als unveränderliche Anhänge; jede Ausgabe durch KoSIT-Validator 1.6.3 mit Konfiguration 2026-08-31 geprüft. Das garantiert technische Formatvalidität, nicht die Richtigkeit vom Nutzer bestätigter Geschäftsdaten.
- Zahlungen und Teilzahlungen getrennt speichern, bis zum offenen Betrag zuordnen; keine Banküberweisung. Storno mit Pflichtgrund, Original und Verlauf bleiben erhalten. Zahlungsstatus aus aktiven Zuordnungen berechnen.
- Lokale kostenlose OCR mit Tesseract.js 7 und deutschen/englischen tessdata_fast-Modellen; keine fremden KI-APIs, keine Übertragung der Belege. PDF-Text über pdftotext, bei Scans bis zu drei gerenderte Seiten mit OCR; DOCX-Text ohne Makro-/Office-Ausführung. Text-PDFs zunächst bis zu zehn Seiten. Vorschläge für Rechnungsnummer/Datum/Fälligkeit und Summen; Einzelpositionen nicht als vollständig erkannt behaupten.
- Nach Upload öffnet sich die Prüfung erkannter Angaben. Nur ausgewählte Felder übernehmen. Eine aus eindeutig passenden Netto-/Steuer-/Bruttosummen abgeleitete Gesamtposition nur nach expliziter Auswahl, nur ohne vorhandene Positionen. Quelle, Modell-/Parserstand, Vorschläge und bestätigte Werte werden nachvollziehbar getrennt gespeichert.
- Kontaktwiederverwendung nur innerhalb der Firma. Finalisierte Rechnungen behalten ihren Adress-/Steuersnapshot.
- Superadmin sieht redigierte Aktivitäten und technische Zustände; keine Belegtexte, Bankdaten, Dateien oder Schreibrechte.

### Tatsächliche zusätzliche API-Endpunkte

- GET /profile; GET /contacts?q= (max. 50 Treffer; Suche zum Eingrenzen).
- POST /documents/:id/finalize mit Version, ausdrücklich geprüften Angaben und Idempotency-Key.
- POST /documents/:id/payments; POST /documents/:id/payments/:paymentId/reverse, jeweils Idempotency-Key.
- POST /attachments/:id/extraction; GET /extractions/:id; POST /extractions/:id/accept mit Beleg-/Erkennungsversion und ausdrücklicher Bestätigung.
- Bestehende Listenfilter unterstützen finalized; Details liefern Zahlungsstatus-Basis und Zahlungsverlauf. Fehlender Betrag bleibt unbekannt; bestätigte Nullrechnung ist keine offene Forderung.

### Betrieb und Grenzen

Werkzeug-/Modellversionen, Original-Downloadquellen und SHA-256-Prüfsummen stehen in apps/api/finance-tools.json. Installation mit pnpm --filter @reluvoai/api setup:finance. Downloads nur beim expliziten Setup, normale TLS-Prüfung, keine automatische Code-/Modellaktualisierung beim App-Start. Java und Poppler (pdftotext/pdftoppm) im PATH erforderlich. OFL-lizenzierte Noto-Schrift unter assets/fonts; Bildverarbeitung mit vorhandener Sharp-Abhängigkeit. Keine GPU erforderlich.
Noch nicht umgesetzt/freigegeben: Gehaltsabrechnung, Kassenanbindung/Tagesumsätze, Bankanbindung, automatischer E-Mail-Versand, Korrektur-/Stornorechnungen, Sonderfälle wie Kleinunternehmer/Reverse Charge/0-Prozent-Ausgabe, analytische Leseschicht und Vorhersagen. Bestätigte Rechnungen deshalb hier nicht direkt editieren/löschen. Produktivfreigabe dieser Fachfälle bleibt separat.
Die Mitarbeiter-App bleibt ohne Finanz-/Gehaltszugriff.

### Verifikation der Aktivierung

API-Build und beide Web-Typechecks bestanden. Bestehende Finanztests mit eingeschränkter Datenbankrolle bestanden.
apps/api/scripts/test-finance-workflows.mjs prüft eigene synthetische Firma und Geschäftsvorgänge unter RLS mit vollständigem ROLLBACK: Eingangsbestätigung, unveränderliche Belege, Idempotenz, Teil-/Vollzahlungen, abgewiesene Überzahlung, Storno, Rechnungsnummern, geprüfte XML/PDF und bestätigte Erkennungsübernahme. Bestehende Geschäftsdaten bleiben unverändert.
Die lokale Ausgabeprüfung hat echte XML-Validierung, Ablehnung inkonsistenter XML, PDF-Textauslesen und echte deutsch/englische Bild-OCR geprüft. Die erzeugte Test-PDF wurde gerendert und visuell kontrolliert.

Abschluss der lokalen Aktivierungsprüfung: Beide APIs (3000/3001) laufen mit den neuen Endpunkten; authentifizierte Finanzliste, Profil mit aktiven Fähigkeiten, Kontaktliste und geschützte Erkennungszugriffe über HTTP geprüft. Firmen-/Sitzungs-/Origin-Grenzen und fehlender Superadmin-Inhaltsendpunkt unverändert. Temporäre Prüfsitzung entfernt. DOCX-Zusatztest mit führenden Nullen bestanden. Letzte Sicherung vor Korrektur 0034: .local/reluvoai-before-0033-finance-activation-1795535882998.dump (10.831.442 Bytes).

## Korrektur der Belegübernahme · 25.11.2026

- Beobachtung: Vorhandene Erkennungen lagen ungeprüft vor; Rechnungssummen ohne ausgewiesene Umsatzsteuer hatten keine übernehmbare Gesamtposition.
- Erkannte leere bzw. übereinstimmende Felder und sicher abgeglichene Summen sind im Prüfdialog vorausgewählt. Abweichende manuelle Angaben und bereits vorhandene Positionen bleiben geschützt. Die ausdrückliche Prüfung/Bestätigung bleibt erforderlich.
- Nach erfolgreicher Übernahme wird der Beleg erneut aus der Datenbank geladen und mit den gespeicherten Werten im Bearbeitungsfenster geöffnet. Ein nachgelagerter Ladefehler wird von einem Speicherfehler unterschieden.
- Parser invoice-fields-v2: flexible Rechnungsnummer-/Datum-/Betragsbezeichnungen, keine Übernahme von Prozentsätzen als Steuerbetrag, 0-Prozent-Gesamtposition bei ausdrücklich fehlender Umsatzsteuer und passender Rechnungssumme. Keine automatische Beurteilung der steuerlichen Berechtigung. Platzhalter bleiben leer.
- Erläuterungsseiten einer Musterrechnung werden nicht für die eigentlichen Rechnungswerte ausgewertet. Nicht eindeutig aufteilbare Summen bleiben zur manuellen Prüfung verfügbar.
- Ältere Ergebnisse können über „Erneut lesen“ aktualisiert werden. Vorhandene Belege wurden nicht automatisch verändert; keine Migration oder Änderung von Datenbankrechten.
- Geprüft: echte PDF- und PNG-Erkennung mit anschließender bestätigter Speicherung, erneutem Lesen der Nummer/Datum/Beträge, 0-/19-Prozent-Fällen und Schutz vor doppelten Positionen. Synthetische Testdaten vollständig zurückgerollt. Auswahl-/Überschreibschutz im Frontend separat geprüft.

## Vereinfachte Admin-Bedienung · 25.11.2026

Alle bestehenden Funktionen bleiben erhalten. Entwürfe lassen sich direkt aus der Liste bearbeiten; bei bestätigten offenen Belegen öffnet „Zahlung erfassen“ direkt das vorhandene Zahlungsfenster. „Details“ enthält weiterhin sämtliche Angaben, Bestätigung, Originalbelege, Druck und Verlauf. Die direkte Aktion lädt zuvor den aktuellen Beleg und respektiert dessen gespeicherten Status.
In der Personalabrechnung ist der nächste Monatsschritt hervorgehoben. Aktualisierung und gegebenenfalls Wiederbearbeitung bleiben unter „Weitere Aktionen“ zugänglich; Berechnungshinweise sind aufklappbar. Bei Tagesumsätzen sind Tagesbericht/Druck und Kassenverwaltung optisch getrennt, die Kassenverwaltung bleibt oben neben „Kasse anlegen“. Beschriftungen zum Hochladen und automatischen Lesen entsprechen dem vorhandenen Ablauf. Keine Änderung an Datenbank, API, Rechten oder Bestätigungsregeln.
