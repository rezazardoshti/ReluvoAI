# ReluvoAI Team · Freigabe der Rechtstexte

Die Rechtstexte im Firmenportal sind eine Prüffassung. Die Fassung vom 6. Dezember 2026 unter `docs/registrierung-vertragsentwuerfe-de.html` dokumentiert den früheren Stand.

## Einbau und Nachweis

- Startseite und Registrierung verlinken auf die eigenständigen Seiten `/impressum`, `/datenschutz`, `/agb` und `/auftragsverarbeitung`. Die Registrierung verlangt eine AGB-Bestätigung und eine Erklärung zur geschäftlichen Nutzung und Vertretungsberechtigung. Der Datenschutzhinweis ist unabhängig davon zugänglich.
- Wenn der API-Dienst mit `REGISTRATION_TERMS_VERSION` konfiguriert ist, prüft er dieselbe Fassung, die im Web-Build unter `VITE_REGISTRATION_TERMS_VERSION` gesetzt ist. Die vorhandene Registrierungshistorie erfasst dann die bestätigte Fassung zusammen mit Firma, Akteur und Zeitpunkt. Die versionierte Annahme wird ohne Schemaänderung dokumentiert.
- Der Paketvertrag ist ein eigenes PDF und nennt die bei seiner Erstellung gültige AGB-Fassung, wenn sie konfiguriert wurde. Die automatische Aktivierungsmail informiert über die Freischaltung. Sie enthält keinen Vertrag. Die Superadmin-Aktion zum Kennzeichnen des Versands verschickt das PDF nicht selbst. Vor Veröffentlichung einen dauerhaften Abruf oder eine dokumentierte PDF-Zustellung je Fassung sicherstellen.
- Im Registrierungsablauf entsteht das Firmenkonto kostenlos. Eine zahlungspflichtige Bestellung wird separat bestätigt. Für Verträge mit Gratiszeitraum die konkrete Buchung exemplarisch bis zum Wechsel in die kostenpflichtige Periode prüfen. Bei jeder vertragswirksamen Textänderung die freigegebene Fassung mit Veröffentlichungszeitpunkt archivieren und beide Versionswerte gemeinsam ändern.

## Angaben vor der verbindlichen Veröffentlichung

| Thema                | Zu bestätigen oder zu ergänzen                                                                                                                                                                                                                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Anbieter             | Schreibweise und ladungsfähige Anschrift, Rechtsform, unmittelbarer Kontakt und gegebenenfalls Register, Vertretung, USt-IdNr. oder Wirtschafts-Identifikationsnummer. Eine persönliche Steuer-ID oder interne Steuernummer gehört nicht ins öffentliche Impressum.                                                      |
| Zielgruppe           | Tatsächlichen reinen B2B-Vertrieb und Umgang mit nicht geschäftlichen Registrierungen prüfen. Die Checkbox erfasst die Erklärung. Sie belegt den Unternehmerstatus nicht allein. Bei Verbraucherangebot Vertragslaufzeiten, Bestellbutton, Widerruf, Kündigungsbutton, Preise und Pflichtinformationen gesondert prüfen. |
| Abrechnung           | Steuerstatus und Darstellung im Stripe-Checkout sowie Preisangebote verifizieren. Vertragsfassung, erster Zahlungstermin, Kündigungsfrist, Laufzeit und Verlängerung pro Paket gegen Angebote und Buchungsmaske abgleichen.                                                                                              |
| Datenschutzhinweise  | Vertragspartner, Empfänger, Speicherorte, Drittlandübermittlungen und Garantien für Hosting, SMTP, den Kündigungseingang bei Gmail, Stripe, Push und mobile Stores feststellen. Protokolle, Sitzungsdaten, lokale Einstellungen, Sprachstatistik, Support und externe Abrufe inventarisieren.                            |
| Löschung             | Tatsächliche Fristen für unbestätigte Registrierungen, Protokolle, Konten, Verträge, Rechnungen, Anhänge, Mobilgeräte und Backups dokumentieren. Rückgabe/Export im Alltag testen.                                                                                                                                       |
| Auftragsverarbeitung | AVV für die Firma dokumentiert abschließen. Anlagen zu TOMs, Unterauftragsverarbeitern, Standorten und Löschung anhand der tatsächlich eingesetzten Dienste ausfüllen. Rollen je Anbieter und Zweck prüfen.                                                                                                              |
| Beschäftigte         | Informationspflichten, Standorterfassung, Krankmeldungen und Lohnunterlagen mit den Kundenrollen abgleichen. Für Fallgruppen wie GPS und besonders geschützte Inhalte notwendige Maßnahmen, Berechtigungen und ggf. Datenschutz-Folgenabschätzung prüfen.                                                                |

## Grundlagen und Vergleich

- [§ 5 DDG](https://www.gesetze-im-internet.de/ddg/__5.html) regelt die Anbieterkennzeichnung, [§ 25 TDDDG](https://www.gesetze-im-internet.de/tdddg/__25.html) den Zugriff auf Endeinrichtungen.
- [DSGVO](https://eur-lex.europa.eu/eli/reg/2016/679/oj/deu), insbesondere Art. 5, 6, 9, 13, 14, 28, 32 und 44 ff.
- [§ 305 BGB](https://www.gesetze-im-internet.de/bgb/__305.html) und [§ 310 BGB](https://www.gesetze-im-internet.de/bgb/__310.html) für AGB, [§ 312j BGB](https://www.gesetze-im-internet.de/bgb/__312j.html) und [§ 312k BGB](https://www.gesetze-im-internet.de/bgb/__312k.html) für Verbraucherabschlüsse, [§ 19 UStG](https://www.gesetze-im-internet.de/ustg_1980/__19.html) für die Kleinunternehmerregelung.
- Clockodo stellt [AGB](https://www.clockodo.com/de/agb/), [Datenschutzhinweise](https://www.clockodo.com/de/datenschutz/) und [AVV/TOM im Trust Center](https://www.clockodo.com/de/trust-center/) getrennt bereit. Die ReluvoAI-Texte beziehen sich auf die eigenen Funktionen und Abläufe.

## Überarbeitete Formulare und Schreiben

Der Paketvertrag enthält getrennte Abschnitte für Vertragspartner und Paket, Abrechnung, Vertragsbeginn, Laufzeit und Vertragsende. Ein in Stripe erst später feststehendes Testendedatum wird im Angebot als Regel erklärt. Beim Eingang einer Kündigung erhält die Firma ein PDF mit dem vorgesehenen Termin. Wenn Stripe die Übertragung bestätigt hat, wird ein zweites PDF mit dem bestätigten Datum in die vorhandene Versandliste aufgenommen. Die Aktion löst keine zusätzliche Zahlung aus. Der Kündigungsgrund ist optional.

Vor Freigabe den kompletten Ablauf mit einer Stripe-Testbuchung prüfen. Dazu gehören die Darstellung in Registrierung und Checkout, die Zustellung beider Kündigungsschreiben, der Übergang vom Gratiszeitraum in die erste kostenpflichtige Periode sowie Datenexport und Zugang nach Vertragsende.
