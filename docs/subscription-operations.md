# Abos und Paketpreise

Umsetzung der freigegebenen Datenhaltung gemäß subscription-packages-review.md. Migration 0036 wird erst nach einer geprüften Sicherung angewendet. Betriebsdaten, Firmenzuordnungen und Fachmodule werden nicht gelöscht.

## Bereiche

- Öffentlich: /preise zeigt den veröffentlichten Katalog und einen unverbindlichen Preisrechner. Registrierung löst keine Zahlung aus.
- Firma: /app/pakete, zusätzlich unter Einstellungen → Abo & Apps. Nur der Inhaber bestätigt Buchungen, Kündigungen und Zahlungsdaten.
- Superadmin: Pakete & Preise mit Katalogversionen, Preisbeispielen für fünf/zehn Mitarbeiter, Firmen-Suche und technischen Zahlungsaufgaben. Keine neuen Zugriffe auf Finanzinhalte.
- Mitarbeiter: Mobile zeigt nur verfügbare Apps; Konto und Passwort bleiben erreichbar. Kein Kauf und keine Zahlungsweiterleitung in der Mitarbeiter-App. Eine laufende Zeit kann trotz abgelaufener Freischaltung beendet werden.

## Preisgrundlage

Alle Geldbeträge werden als ganze Cent gespeichert. Basis: 1.999 Cent je Firma einschließlich fünf aktiven Mitarbeitern; darüber 200 Cent je aktivem Mitarbeiter. Zeiterfassung 49, Arbeitsplan 29, Abwesenheiten 99, Postfach 49 Cent je aktivem Mitarbeiter; Finanzen 1.499 Cent je Firma. Zusatz-Apps zählen auch die ersten fünf Mitarbeiter. Reine Adminzugänge und Personalstatus außerhalb „active“ zählen nicht. Basis, Team und Komplett sind Vorauswahlen derselben Preise.

Bestehende Firmen starten als „legacy“ mit ihrem bisherigen Zugriff ohne Abrechnung. Neue Firmen haben zunächst keinen bezahlten App-Zugriff. Eine bestätigte Auswahl erzeugt einen dauerhaften Zahlungsauftrag, keine Zahlungsbestätigung. Kataloge sind nach Veröffentlichung unveränderlich; bestehende Verträge behalten ihre Preisversion. Preisangebote gelten 15 Minuten und prüfen Version und aktuelle Mitarbeiterzahl erneut.

## Zahlungsanbindung einrichten

Standard: BILLING_MODE=disabled. Es werden keine echten Zahlungen ausgelöst. Schlüssel gehören ausschließlich in die geschützte Serverumgebung, niemals ins Repository oder in Browser/Mobile.

Konfiguration: BILLING_MODE=test oder live; BILLING_STRIPE_SECRET_KEY und BILLING_STRIPE_WEBHOOK_SECRET passend zur Betriebsart; BILLING_PAYMENT_METHODS=card,sepa_debit,paypal,bank_transfer; BILLING_AUTOMATIC_TAX=true. COMPANY_URL muss dem tatsächlichen Firmen-Origin entsprechen. Stripe API-Version 2025-04-30.basil.

Die konkreten Zahlungsarten müssen im Händlerkonto für wiederkehrende Zahlungen verfügbar und freigeschaltet sein. Stripe Tax, Steuerregistrierungen und Unternehmensangaben vor Freischaltung prüfen. PayPal benötigt die entsprechende Freigabe für spätere Zahlungen. Überweisungen verwenden eine Stripe-Rechnung mit individuellen Zahlungsanweisungen und automatischer Zuordnung, keine selbst erfundene Bankverbindung.

Webhook: POST /v1/billing/stripe/webhook. Ereignisse: checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed, invoice.paid, invoice.payment_failed, invoice.finalized, customer.subscription.updated, customer.subscription.deleted, subscription_schedule.updated, subscription_schedule.released. Signaturprüfung benötigt die unveränderten Anfragedaten; Browser-Rückkehr und reine Checkout-Bestätigung gewähren keinen bezahlten Zugriff.

Zahlungsaufträge haben dauerhafte Schlüssel gegen doppelte Ausführung, begrenzte Wiederholungen und eine Prüffrist. Nach mehr als 23 Stunden werden unklare Zahlungsaufträge nicht blind neu gesendet. Dann wird zuerst der Anbieterstand abgeglichen. Keine manuellen „bezahlt“-Schalter. Ein Hintergrundabgleich ergänzt fehlende oder vertauschte Rückmeldungen.

## Änderungen und Schutz

Erweiterungen werden mit einem zeitlich fixierten Anbieter-Voranschlag bestätigt und erst nach Zahlung wirksam. Verkleinerungen/Kündigungen gelten zum Ende des bezahlten Zeitraums. Mitarbeitererhöhungen werden anteilig synchronisiert, Verringerungen im nächsten Abrechnungsmonat. Bei ausstehender Verlängerungszahlung gelten höchstens sieben Tage Kulanz ab dem bereits bezahlten Ende; erneute Prüfungen verlängern diese Frist nicht.

Original-Rechnungsdaten und bestätigte Preisschnappschüsse bleiben erhalten. Firmen mit Zahlungsanbindung oder Abo-Rechnungen können nicht durch die allgemeine Firmenlöschung entfernt werden. Für unbenutzte Firmen ohne Zahlungsbindung gelten weiterhin die bisherigen geschützten Löschregeln. Bei der Prüfung wurde eine bereits bestehende allgemeine Sperre durch nicht registrierte Finanz-Abhängigkeiten festgestellt; die Abo-Erweiterung umgeht diese Sperre nicht. Die neuen Abo-Abhängigkeiten werden ausdrücklich erkannt, tatsächliche Abo-Rechnungen bleiben geschützt.

## Prüfung vor echtem Verkauf

Die automatisierten Prüfungen verwenden ausschließlich eine lokale Datenbanktransaktion mit anschließendem ROLLBACK und einen simulierten Zahlungsanbieter. Sie ersetzen keine vollständige Stripe-Testbuchung. Vor Livebetrieb jede im Händlerkonto aktivierte Zahlungsart einschließlich asynchroner SEPA-Zahlung, Fehlzahlung, Überweisung, Teilmonat, Mitarbeiteränderung, Paketwechsel, Kündigung und Rückmeldungswiederholung im Stripe-Testbetrieb durchspielen. Auch Umsatzsteuerangaben und verbindliche Vertragsinformationen prüfen.

Primärquellen: https://docs.stripe.com/payments/paypal , https://docs.stripe.com/billing/subscriptions/bank-transfer , https://docs.stripe.com/api/subscriptions/update?api-version=2025-04-30.basil , https://docs.stripe.com/api/invoices/create_preview?api-version=2025-04-30.basil , https://docs.stripe.com/events/manage-webhook-endpoints .

## Preisänderung vom 29.11.2026

Die neuen Preise werden als eigener veröffentlichter Katalog gespeichert. Der ursprüngliche Katalog und bereits vereinbarte Abos bleiben erhalten. Es werden keine Tabellen, Spalten oder Rechte geändert. Lokal nach Datensicherung: node apps/api/scripts/publish-billing-prices.mjs --apply. Ohne --apply zeigt der Befehl nur den Preisvorschlag. Das Werkzeug veröffentlicht die Vorgaben aus packages/module-catalog/pricing.mjs; die Mitarbeiterstaffel bleibt unverändert. Bei fünf aktiven Mitarbeitern kosten Basis / Team / Komplett nun 19,99 / 28,84 / 46,28 Euro netto, bei zehn 29,99 / 47,69 / 67,58 Euro netto im Monat.

## Lokaler Stripe-Test und Verbindung zum Chat

Die Stripe-Verbindung des Chats dient zur Kontoprüfung und ersetzt keinen dauerhaften Testzugang des lokal laufenden Servers. Das lokale Konto wird über BILLING_STRIPE_ACCOUNT_ID fest zugeordnet; ein fremder Schlüssel wird vor dem Erstellen von Zahlungsobjekten abgewiesen. Unterstützt werden geheime und begrenzte Schlüssel der jeweiligen Betriebsart. Schlüssel werden nie im Frontend oder im Chat ausgegeben.

Die Projektwerkzeuge werden einmalig mit pnpm setup:billing:tools installiert (offizielles Stripe-CLI-Archiv mit geprüfter SHA-256-Summe). Anschließend pnpm setup:billing:test starten und den geheimen Testschlüssel ausschließlich in die unsichtbare Eingabe kopieren. Der Assistent prüft das Konto, holt die lokale Signaturprüfung für Rückmeldungen, speichert die Testkonfiguration im ignorierten apps/api/.env und startet die APIs neu. Das Fenster muss für die Weiterleitung der Zahlungsrückmeldungen offen bleiben. Die Einrichtung ändert keine Tabellen oder Rechte.

Für den ersten Test wurde am 29.11.2026 ausdrücklich „Zuerst Testkauf ohne Steuerberechnung“ gewählt. BILLING_TEST_SKIP_TAX=true gilt ausschließlich für diesen lokalen Test. Der Assistent aktiviert zunächst nur Karte; weitere Zahlungsarten werden erst nach Prüfung der Kontofreigaben ergänzt. Der Livebetrieb bleibt davon getrennt. Stripe Tax meldete noch eine fehlende Firmenanschrift; für spätere Steuerberechnung sind die tatsächlichen Angaben des ReluvoAI-Betreibers und dessen Steuerregistrierungen erforderlich. Es werden keine Firmendaten aus Kundendatensätzen als Betreiberadresse übernommen.

Im Superadmin gibt es eine echte Verbindungsprüfung sowie die Anzeige ausstehender Buchungen und der zugehörigen Firma. Die Liste aktualisiert sich im Hintergrund, solange keine Preise bearbeitet werden. Der Firmenadmin erhält nach Rückkehr von Stripe einen frischen Zahlungsstand. Kostenlos ausgewählte Apps bei null Mitarbeitern werden im bestätigten Vertrag festgehalten; Checkout erhält ausschließlich Positionen mit positiver Menge. Ein vollständiger Kauf bleibt bis zum Einrichten des lokalen Testschlüssels und der Zahlungsrückmeldungen unbestätigt.

Der Stripe-Kontoname wurde als „relunoai.de“ vorgefunden. Eigene Kontonamen werden laut Stripe über https://dashboard.stripe.com/settings/account geändert; die verfügbare Konto-API bietet hierfür keinen Schreibzugriff. Die Browsersteuerung wurde wegen nicht sicher ermittelbarer Browseradresse beendet. Produkte im Code heißen bereits „ReluvoAI“; eine tatsächliche Namensänderung im Stripe-Konto darf erst nach erneuter Kontoprüfung als erledigt gemeldet werden.

Der direkte Stripe-Test bestätigte: Checkout lehnt eine Position mit Menge null ab. Nach Korrektur wurde eine unbezahlte Test-Checkout-Sitzung über 19,99 EUR monatlich erstellt (keine Subscription und kein Zahlungsabschluss). Diese isolierte Diagnose ist nicht mit einem Firmen-Abo verbunden und ersetzt keinen vollständigen lokalen Kauf. Die Zahlungsseite wird nicht als Kunden-Buchungslink ausgegeben.

## Livebetrieb für team.reluvoai.com

Das Firmenportal verwendet COMPANY_URL=https://team.reluvoai.com. Auf dem Produktionsserver NODE_ENV=production setzen. Eine eigene Produktionsdatenbank verwenden. Testabos, Testkunden und Zahlungsaufgaben gehören ausschließlich zur Testumgebung.

Vor Verkaufsbeginn das verifizierte Live-Händlerkonto und das Auszahlungskonto im Stripe-Dashboard prüfen. Karte, SEPA-Lastschrift und PayPal für wiederkehrende Zahlungen prüfen und aktivieren. Euro-Überweisung ist ein eigener Rechnungsablauf. In BILLING_PAYMENT_METHODS nur tatsächlich verfügbare Verfahren hinterlegen. Steuerregistrierung und Rechnungsdaten vor der ersten Rechnung prüfen.

Für den öffentlichen API-Eingang /v1/billing/stripe/webhook ein Live-Ereignisziel anlegen. Benötigte Ereignisse: checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed, invoice.paid, invoice.payment_failed, invoice.finalized, customer.subscription.updated und customer.subscription.deleted. Bei gemeinsamer Domain diesen Pfad an die API weiterleiten.

Erst zur Freigabe BILLING_MODE=live mit Live-Konto-ID, passendem Server-Schlüssel, Signaturgeheimnis dieses Live-Ereignisziels und BILLING_AUTOMATIC_TAX=true in der geschützten Serverumgebung setzen. Alle Verfahren zuvor mit Testzahlungen einschließlich zeitversetzter Bestätigung prüfen. Anschließend die Live-Kontoverbindung und den Live-Preiskatalog im Superadmin prüfen.
