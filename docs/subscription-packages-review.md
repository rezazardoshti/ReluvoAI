# Pakete und Abos zur Freigabe

Stand 29.11.2026. Das Preismodell und die Umsetzung in drei Schichten sind beauftragt. Die nachstehenden neuen Tabellen und Datenbankregeln benötigen noch die gesonderte Zustimmung gemäß AGENTS.md und docs/database-review.md. Bis dahin keine Migration, keine automatische Rechnung und keine Änderung bestehender Zugriffe.

## Beschlossenes Angebot

Alle Preise monatlich netto in EUR. Basis: 19 EUR pro Firma, Personal und Projekte, fünf aktive Mitarbeiter enthalten. Ab dem sechsten aktiven Mitarbeiter 2 EUR pro Person zusätzlich. Zeiterfassung 2,50 EUR, Arbeitsplan 1,50 EUR, Abwesenheiten 1 EUR und Postfach 0,50 EUR jeweils für jeden aktiven Mitarbeiter einschließlich der ersten fünf. Finanzen 19 EUR pro Firma. Reine Adminzugänge ohne Mitarbeiterprofil und archivierte/inaktive Profile zählen nicht. Maßgeblich ist employees.status='active', nicht eine frei eingegebene Teamgröße oder die Zahl der Logins.

Basis, Team und Komplett sind Vorauswahlen desselben Katalogs. Team enthält Basis, Zeiterfassung, Arbeitsplan, Abwesenheiten. Komplett zusätzlich Postfach und Finanzen. Chat bleibt außerhalb des Verkaufsangebots.

| Mitarbeiter |     Basis |      Team |   Komplett |
| ----------- | --------: | --------: | ---------: |
| 5           | 19,00 EUR | 44,00 EUR |  65,50 EUR |
| 10          | 29,00 EUR | 79,00 EUR | 103,00 EUR |

Änderungen von Preisen erzeugen eine neue unveränderliche Katalogversion. Bestehende Vertragsversionen werden nicht rückwirkend überschrieben. App-Erweiterungen werden mit Preisvorschau bestätigt; Reduzierungen und Kündigung wirken zum Ende des bezahlten Zeitraums. Für gleichzeitig hinzugefügte und entfernte Apps werden die Erweiterung und die vorgemerkte Reduzierung getrennt dargestellt.

## Zahlungsablauf

Gewünscht sind Stripe für Karte und SEPA sowie PayPal und Überweisung. Karte/SEPA/PayPal nutzen den dafür freigeschalteten Stripe-Checkout; Überweisung verwendet Stripe-Rechnungen und Banküberweisungsanweisungen. Verfügbarkeit hängt von der Freischaltung im Händlerkonto ab. Keine Überweisung wird als erfolgreich behandelt, bevor Stripe den Zahlungseingang bestätigt. Bei asynchronen Zahlungen erscheint „Zahlung wird geprüft“; eine Rückkehr aus dem Browser allein erzeugt keinen Bezahlt-Status.

Standard ist deaktivierte Zahlungsanbindung. Es werden keine Live-Zahlungen ausgelöst. Die Oberfläche zeigt die Einrichtungsvoraussetzungen für den Superadmin. Stripe-Geheimschlüssel und Webhook-Geheimnis bleiben in der Serverkonfiguration; keine Schlüssel, Kartendaten, SEPA-Mandate oder IBANs werden an die mobile App ausgegeben oder in den hier beschriebenen Tabellen gespeichert. Steuer-/Endbeträge und Zahlungsbestätigung kommen aus dem Zahlungsablauf; der lokale Rechner zeigt ausdrücklich Nettopreise.

## Gemeinsame Felder und Regeln

UUID-Schlüssel werden serverseitig erzeugt. Geldbeträge sind ganze Centbeträge (bigint, nicht negativ, mit Obergrenze), Währung EUR, Zeitpunkte timestamptz in UTC. Firmen-Tabellen enthalten company_id als FK companies(id), getrennt indiziert. Fachliche Änderungen nutzen Versionen und Idempotenz. Keine zusätzlichen Rechte für gewöhnliche Mitarbeiter auf Abo-, Preisvertrags- oder Zahlungsinhalte.

Die folgenden neun Tabellen sind der konkrete Entwurf. Tabellen 1 und 2 sind ein globaler Katalog; die übrigen Datensätze sind Firmen zugeordnet, bei globalen technischen Ereignissen ausdrücklich ohne Firma. Veröffentlichte Preise, bestätigte Vertragsstände und Rechnungen werden historisch erhalten.

### 1 billing_catalogs

Zweck: Ein globaler, versionierter Preiskatalog, aus dem alle drei Paketkombinationen dieselben Preise beziehen.

| Feld                                     | Typ und Pflicht                       | Bedeutung                                 |
| ---------------------------------------- | ------------------------------------- | ----------------------------------------- |
| id                                       | uuid PK                               | Katalogversion                            |
| number                                   | integer, eindeutig, Pflicht           | Fortlaufende Versionsnummer               |
| state                                    | text, Pflicht, draft/published        | Entwurf oder veröffentlicht               |
| currency                                 | char(3), Pflicht, EUR                 | Einheitliche Währung                      |
| included_employees                       | integer, Pflicht, initial 5           | Im Basispreis enthaltene Profile          |
| revision                                 | integer, Pflicht, initial 1           | Schutz gegen gleichzeitiges Überschreiben |
| created_at, published_at                 | timestamptz, created Pflicht          | Entwurf und Veröffentlichung              |
| created_by_user_id, published_by_user_id | uuid FK users, veröffentlicht Pflicht | Verantwortliche Superadmins               |

Nur aktive Superadmins schreiben. Firmenadmins dürfen veröffentlichte Kataloge lesen, Mitarbeiter erhalten nur die daraus abgeleiteten App-Rechte. number ist global eindeutig. Entwürfe dürfen bearbeitet, veröffentlichte Beträge nicht verändert oder gelöscht werden. Ein teilweiser Katalog kann nicht veröffentlicht werden. Neue Veröffentlichungen überschreiben keine Vertragsbezüge.

### 2 billing_prices

Zweck: Sieben normalisierte Preispositionen pro Katalog: Basis, zusätzliche Mitarbeiter und fünf Zusatz-Apps.

| Feld                                       | Typ und Pflicht                   | Bedeutung                                                                       |
| ------------------------------------------ | --------------------------------- | ------------------------------------------------------------------------------- |
| id                                         | uuid PK                           | Preisposition                                                                   |
| catalog_id                                 | uuid FK billing_catalogs, Pflicht | Zugehöriger Katalog                                                             |
| code                                       | text, Pflicht                     | base, extra_employee, zeiten, arbeitsplan, abwesenheiten, dokumente, rechnungen |
| basis                                      | text, Pflicht                     | company, employee, employee_above_included                                      |
| unit_cents                                 | bigint, Pflicht                   | Preis je Firma/Person und Monat                                                 |
| stripe_test_price_id, stripe_live_price_id | text, optional                    | Getrennte Zahlungsanbieter-Preisreferenzen                                      |
| created_at                                 | timestamptz, Pflicht              | Anlagezeit                                                                      |

Eindeutig (catalog_id,code), Stripe-Referenzen je Betriebsart eindeutig. Veröffentlichte Positionen sind preislich unveränderlich; ausschließlich geprüfte Anbieterzuordnungen dürfen nachgetragen werden. Im Frontend werden die fünf Zusatz-Apps als einzelne Optionen gezeigt. Rechte wie beim Katalog; keine beliebigen App-Schlüssel oder negativen Preise.

### 3 billing_subscriptions

Zweck: Genau ein aktueller Abozustand pro Firma einschließlich bezahltem Zeitraum, gebuchten Apps und vorgemerkten Reduzierungen.

| Feld                                          | Typ und Pflicht                               | Bedeutung                                      |
| --------------------------------------------- | --------------------------------------------- | ---------------------------------------------- |
| company_id                                    | uuid PK/FK companies                          | Eindeutige Firmenzuordnung                     |
| state                                         | text, Pflicht                                 | legacy, incomplete, active, past_due, canceled |
| catalog_id                                    | uuid FK billing_catalogs, optional bei legacy | Vereinbarte Preisversion                       |
| addons                                        | text[], Pflicht, kanonisch                    | Gebuchte Zusatz-Apps                           |
| scheduled_addons                              | text[], optional                              | Auswahl ab kommendem Zeitraum                  |
| cancel_at_period_end                          | boolean, Pflicht, false                       | Kündigung vorgemerkt                           |
| current_period_start, current_period_end      | timestamptz, optional bei legacy/incomplete   | Anbieterzeitraum                               |
| paid_through, grace_until                     | timestamptz, optional                         | Bestätigte Abdeckung und begrenzte Kulanz      |
| active_employee_count, charged_employee_count | integer, Pflicht, nicht negativ               | Tatsächliche Profile und synchronisierte Menge |
| provider_mode                                 | text, Pflicht, disabled/test/live             | Trennung der Betriebsarten                     |
| stripe_customer_id, stripe_subscription_id    | text, optional, je Modus eindeutig            | Geprüfte Anbieterbezüge                        |
| version                                       | integer, Pflicht, initial 1                   | Schutz vor parallelen Aboänderungen            |
| created_at, updated_at                        | timestamptz, Pflicht                          | Lebenszyklus                                   |

Firmenadmin liest eigenes Abo; verbindliche Änderung nur durch Firmeninhaber/Owner. Superadmin sieht technische Abo-, Rechnungs- und Firmenstände, erhält dadurch keine neuen Personal-/Finanzinhaltsrechte. Mitarbeiter erhalten ausschließlich eine reduzierte Liste freigeschalteter Apps. Bezahlt-Status wird nicht vom Browser gesetzt.

Bestehende Firmen starten als legacy mit ihren bisherigen Funktionen, ohne neue Rechnung und ohne automatischen Vertragsabschluss. Erst eine ausdrücklich bestätigte Buchung startet ein neues kostenpflichtiges Abo. Neue Firmen erhalten nach Einführung die Basis, Zusatz-Apps erst nach Freischaltung. Zugriff setzt daneben weiterhin bestehende Rollenrechte voraus.

### 4 billing_changes

Zweck: Verbindliche, befristete Preisangebote und nachvollziehbare Aboänderungen mit Schutz vor doppelter Bestätigung.

| Feld                                   | Typ und Pflicht                          | Bedeutung                                                                  |
| -------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------- |
| id                                     | uuid PK                                  | Angebots-/Änderungsnummer intern                                           |
| company_id, actor_user_id              | uuid FK, Pflicht                         | Firma und bestätigender Inhaber                                            |
| catalog_id                             | uuid FK billing_catalogs, Pflicht        | Unveränderliche Preisversion                                               |
| kind                                   | text, Pflicht                            | start, upgrade, downgrade, cancel, seat_update                             |
| state                                  | text, Pflicht                            | quoted, accepted, checkout_pending, scheduled, applied, failed, superseded |
| base_version                           | integer, Pflicht                         | Abozustand bei Angebotserstellung                                          |
| target_addons, current_addons          | text[], Pflicht                          | Geprüfte Änderung                                                          |
| employee_count                         | integer, Pflicht                         | Serverseitig ermittelte aktive Profile                                     |
| monthly_net_cents, previous_net_cents  | bigint, Pflicht                          | Vergleichbare Monatsbeträge                                                |
| price_snapshot, provider_preview       | jsonb, Pflicht/optional                  | Vollständige geprüfte Positionen, anteilige Anbieterwerte/Steuerbeträge    |
| proration_at, effective_at, expires_at | timestamptz, passend zum Zustand Pflicht | Berechnungsstichtag, Wirksamkeit und Angebotsablauf                        |
| request_key, payload_hash              | uuid und char(64), Pflicht               | Idempotenz pro Firma/Actor                                                 |
| stripe_checkout_id, stripe_schedule_id | text, optional                           | Anbieterreferenzen                                                         |
| created_at, accepted_at, completed_at  | timestamptz                              | Historie der Bestätigung                                                   |

Eindeutig (company_id,actor_user_id,request_key). Veraltete Mitarbeiterzahl, Preisversion oder Abo-Version erfordert ein neues Angebot. Keine Abbuchung aus frei übermittelten Frontend-Beträgen. Ein aktiver Bestellvorgang pro Firma wird gegen konkurrierende Vorgänge gesichert. Nach Bestätigung bleiben Vereinbarung und Preispositionen unverändert.

### 5 billing_usage_events

Zweck: Serverseitiger Verlauf aktiver Mitarbeiterzahlen für korrekte Abrechnung und spätere aggregierte Analysen.

| Feld                       | Typ und Pflicht             | Bedeutung                                                          |
| -------------------------- | --------------------------- | ------------------------------------------------------------------ |
| id                         | uuid PK                     | Nutzungsereignis                                                   |
| company_id                 | uuid FK, Pflicht            | Firma                                                              |
| employee_id                | uuid FK employees, optional | Auslösendes Profil, bei berechtigter endgültiger Löschung auf NULL |
| employee_version           | integer, Pflicht            | Schutz vor doppeltem Zählen derselben Statusänderung               |
| previous_count, next_count | integer, Pflicht            | Aktive Zahl vor und nach Statusänderung                            |
| occurred_at                | timestamptz, Pflicht        | Tatsächlicher Änderungszeitpunkt                                   |
| actor_user_id              | uuid FK users, optional     | Auslösender berechtigter Nutzer                                    |
| reason                     | text, Pflicht               | activated, deactivated, reconciled                                 |

Eindeutigkeit je Firma/Profilversion. Ein geschützter Trigger zählt nur echte Änderungen von/nach status='active'; zusätzliche Konten und Logins zählen nicht. Abgleichjob korrigiert Abweichungen aus tatsächlichen Profilen, erfindet aber keine belegte Nutzung. Keine Namen, E-Mails oder Gesundheitsdaten. Senkungen der berechneten Menge werden erst zum kommenden Abrechnungszeitraum berücksichtigt; Erhöhungen werden mit nachvollziehbarer anteiliger Abrechnung synchronisiert. Das akzeptierte Abo muss diese personenbezogene Abrechnung deutlich nennen.

### 6 billing_provider_events

Zweck: Sichere Verarbeitung signierter Stripe-Rückmeldungen ohne Mehrfachfreischaltung oder Mehrfachbuchung.

| Feld                      | Typ und Pflicht                 | Bedeutung                                            |
| ------------------------- | ------------------------------- | ---------------------------------------------------- |
| event_id, provider_mode   | text, gemeinsam PK              | Eindeutiges Stripe-Ereignis und Test/Live-Trennung   |
| company_id                | uuid FK, optional bis Zuordnung | Geprüfte Firma                                       |
| event_type, object_id     | text, Pflicht                   | Art und Anbieterobjekt                               |
| payload_hash              | char(64), Pflicht               | Integritätsprüfung                                   |
| safe_payload              | jsonb, Pflicht                  | Nur erforderliche IDs, Status, Zeiträume und Beträge |
| state                     | text, Pflicht                   | received, processing, done, ignored, failed          |
| attempts                  | integer, Pflicht                | Wiederholungszähler                                  |
| received_at, processed_at | timestamptz                     | Verarbeitung                                         |
| error_code                | text, optional                  | Technischer Fehler ohne Geheimnisse                  |

Nur der Server schreibt nach Signaturprüfung auf unverändertem Request-Body; öffentliche Webhook-Anfragen ohne gültige Signatur dürfen keine Daten speichern. Ereignisse außerhalb des konfigurierten Modus, unbekannte Kunden und unpassende Beträge/Preise werden nicht freigeschaltet. Der Server gleicht veraltete oder ungeordnet eintreffende Ereignisse gegen den aktuellen Anbieterzustand ab.

### 7 billing_outbox

Zweck: Wiederholbare Anbieteraufrufe außerhalb von Datenbanktransaktionen, einschließlich Wiederherstellung nach einem Neustart.

| Feld                                      | Typ und Pflicht                               | Bedeutung                                                                                        |
| ----------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| id                                        | uuid PK                                       | Aufgabe                                                                                          |
| company_id                                | uuid FK, optional bei Katalogveröffentlichung | Firmen- oder globale Aufgabe                                                                     |
| change_id                                 | uuid FK billing_changes, optional             | Zugehörige bestätigte Änderung                                                                   |
| kind                                      | text, Pflicht                                 | catalog_sync, checkout, bank_transfer, subscription_update, seat_update, cancellation, reconcile |
| operation_key, payload_hash               | text eindeutig, char(64), Pflicht             | Anbieter-Idempotenz                                                                              |
| safe_payload                              | jsonb, Pflicht                                | Nur freigegebene IDs und Parameter                                                               |
| state                                     | text, Pflicht                                 | pending, running, done, failed                                                                   |
| attempts, next_at, locked_at, finished_at | integer/timestamptz                           | Begrenzte Wiederholungen und Arbeitslease                                                        |
| provider_reference, error_code            | text, optional                                | Ergebnis und sichere Diagnose                                                                    |
| created_at                                | timestamptz, Pflicht                          | Aufgabenerstellung                                                                               |

Nur Server und geschützte Superadmin-Wiederholung lesen/bearbeiten Aufgaben. Keine Bank- oder Kartendaten und keine Schlüssel. Fehlgeschlagene ältere Zahlungsoperationen werden nicht blind neu angelegt; nach Ablauf der sicheren Idempotenz wird zuerst abgeglichen. Ein Ausfall des Zahlungsanbieters darf keine Personaländerung unbemerkt rückgängig machen oder doppelt abbuchen.

### 8 billing_invoices

Zweck: Geschützte Spiegelung tatsächlicher Anbieterrechnungen für Aboverwaltung und Support, getrennt von den Kundenrechnungen der Firmen-Finanz-App.

| Feld                                                     | Typ und Pflicht            | Bedeutung                                           |
| -------------------------------------------------------- | -------------------------- | --------------------------------------------------- |
| id                                                       | uuid PK                    | Lokale Rechnung                                     |
| company_id                                               | uuid FK, Pflicht           | Empfängerfirma                                      |
| provider_mode, stripe_invoice_id                         | text, gemeinsam eindeutig  | Anbieterrechnung                                    |
| invoice_number                                           | text, optional bei Entwurf | Tatsächliche Rechnungsnummer                        |
| state                                                    | text, Pflicht              | draft, open, paid, void, uncollectible              |
| currency                                                 | char(3), Pflicht, EUR      | Währung                                             |
| net_cents, tax_cents, total_cents, paid_cents, due_cents | bigint, Pflicht            | Geprüfte Anbieterbeträge                            |
| period_start, period_end, due_at, paid_at                | timestamptz                | Zeitraum und Zahlungsstand                          |
| hosted_url, pdf_url                                      | text, optional             | Geprüfte HTTPS-Stripe-Links, nur berechtigte Admins |
| line_snapshot                                            | jsonb, Pflicht             | Rechnungsposten und Mengen ohne Zahlungsgeheimnisse |
| created_at, updated_at                                   | timestamptz, Pflicht       | Synchronisierung                                    |

Firmeninhaber und berechtigte Superadmins lesen; Mitarbeiter nicht. Nur geprüfte Anbieterantworten ändern Zahlungsstände. Bezahlte Rechnungsinhalte werden nicht überschrieben; Korrekturen erfolgen beim Anbieter und werden separat gespiegelt. Keine erfundenen Rechnungsnummern oder manuell behaupteten Zahlungseingänge.

### 9 billing_audit_events

Zweck: Unveränderlicher Verlauf von Preisveröffentlichungen, bestätigten Aboänderungen, Kündigungen und technischen Zahlungszuständen.

| Feld                           | Typ und Pflicht             | Bedeutung                                                           |
| ------------------------------ | --------------------------- | ------------------------------------------------------------------- |
| id                             | uuid PK                     | Ereignis                                                            |
| company_id                     | uuid FK companies, optional | Firmen- oder globales Ereignis                                      |
| actor_user_id                  | uuid FK users, optional     | Verantwortlicher oder System                                        |
| source                         | text, Pflicht               | platform, company, provider, system                                 |
| action, entity_type, entity_id | text/uuid, Pflicht          | Nachvollziehbarer Bezug                                             |
| occurred_at                    | timestamptz, Pflicht        | Zeitpunkt                                                           |
| details                        | jsonb, Pflicht              | Geänderte Appauswahl, Preise, Mengen und Versionen ohne Geheimnisse |

Nur Server fügt an; kein Überschreiben oder Löschen einzelner Ereignisse. Firmeninhaber lesen ihren Verlauf, Superadmins den Plattformverlauf. Personenbezogene Rohinhalte und Zahlungsgeheimnisse bleiben ausgeschlossen.

## Datenbankrechte und Einführung

Alle neun Tabellen mit RLS/FORCE RLS und minimalen reluvo_app-Rechten. Globale Leserechte nur auf veröffentlichte Preiskataloge; keine globale Leseberechtigung auf Firmen-Abos/Rechnungen. Firmenzuordnung wird aus der aktiven Sitzung geprüft. Superadminrechte werden aus der aktiven Plattform-Sitzung geprüft. Keine Berechtigung wird aus einer übermittelten company_id allein abgeleitet.

Neue geschützte Lesevorgänge liefern an Mitarbeiter ausschließlich App-Kennungen und Freischaltungsstatus ihrer Firma. Mitarbeiter erhalten keine Paketpreise, Kundennummern oder Zahlungsinformationen. Backend-Prüfungen schützen auch direkte Aufrufe deaktivierter Apps. Profil, Passwort, Abmeldung und sicherheitsrelevante Funktionen bleiben verfügbar. Eine bereits laufende eigene Zeitbuchung darf auch nach einer Einschränkung sicher beendet werden.

Vor Anwendung: Sicherung der bestehenden Datenbank. Bestehende Firmen erhalten nur den unberechneten legacy-Zustand. Keine vorhandenen Fachdatensätze werden geändert, gelöscht oder neu zugeordnet. Die Firmenlöschvorschau erhält die neuen Mengen; echte Abos/Rechnungen blockieren eine endgültige Löschung ohne gesonderte Aufbewahrungsentscheidung. Eine ungenutzte legacy-Firma kann weiter über den bestehenden geprüften Löschablauf entfernt werden. Bei berechtigter endgültiger Personallöschung bleibt nur der anonyme Mengenverlauf.

## Quellen für die Zahlungsintegration

- https://docs.stripe.com/payments/paypal
- https://docs.stripe.com/billing/subscriptions/bank-transfer
- https://docs.stripe.com/api/subscriptions/update?api-version=2025-04-30.basil
- https://docs.stripe.com/api/invoices/create_preview?api-version=2025-04-30.basil
- https://docs.stripe.com/events/manage-webhook-endpoints

Die Oberfläche und der Nettopreisrechner können vorbereitet werden, bevor die Datenspeicherung freigegeben wird. Dieses Dokument allein ist keine Freigabe zur Anwendung.

## Freigabe

Am 29.11.2026 ausdrücklich bestätigt: „Ja, mit Sicherung umsetzen“. Die Initialpreise sind genehmigte Konfiguration, keine Geschäftsdaten. Initiale Katalogeinträge werden als Systemanlage ohne behaupteten Benutzeractor gespeichert. Neue Firmen können ihre Registrierung und Aboauswahl abschließen; die kostenpflichtige Basis wird nach Buchung/Zahlungsbestätigung freigeschaltet. Eigene mobile Profil- und Sicherheitsfunktionen bleiben unabhängig erreichbar.

## Spätere Preisentscheidung – 29.11.2026

Der Product Owner hat die Startpreise geändert: Basis 19,99 Euro je Firma/Monat; Zeiterfassung 0,49, Arbeitsplan 0,29, Abwesenheiten 0,99 und Postfach 0,49 Euro je aktivem Mitarbeiter/Monat; Finanzen 14,99 Euro je Firma/Monat. Fünf enthaltene Mitarbeiter und 2 Euro für jeden weiteren Mitarbeiter in der Basis bleiben bestehen. Diese Preisentscheidung ersetzt die ursprünglichen Beträge in Abschnitt 1 für neue Buchungen; die freigegebene Datenstruktur und historische Preisversionen bleiben erhalten.
