# ReluvoAI · Dokumentenaustausch

Freigegeben sind der Dateiversand, die Archivierung durch Firmenadmins und die endgültige Löschung archivierter Sendungen durch Superadmins. Migration `0008-documents.sql` enthält das Datenmodell.

Das Modul **Dokumente** übernimmt den Dateiaustausch. Im Firmen-Web wählt ein Firmenadmin einen aktiven Mitarbeiter und sendet ihm eine Datei mit optionaler Nachricht. In der Mobile-App findet der Mitarbeiter seine gesendeten und empfangenen Dateien und kann eine Datei an die Firmenadministration senden. Im Firmen-Web lassen sich die Sendungen nach Mitarbeiter, Richtung und Datum filtern.

Für die erste Version sind einzelne PDF-, JPG- und PNG-Dateien bis 10 MiB pro Sendung vorgesehen. Das Backend prüft Größe und Dateityp. Der Abruf läuft über dieselbe Anmeldung und Firmenprüfung wie der Versand. Ein Download speichert den Originaldateinamen in bereinigter Form und liefert die Datei als Anhang aus.

## Tabellen

### `document_transfers`

Eine Zeile je Sendung. Pflichtfelder sind in der Tabelle mit „Ja“ angegeben.

| Feld                | Typ         | Pflicht | Bedeutung                                                                                                           |
| ------------------- | ----------- | ------- | ------------------------------------------------------------------------------------------------------------------- |
| `id`                | UUID        | Ja      | Vom Server erzeugte Kennung der Sendung.                                                                            |
| `company_id`        | UUID        | Ja      | Verweis auf die Firma.                                                                                              |
| `employee_id`       | UUID        | Ja      | Verweis auf den beteiligten Mitarbeiter derselben Firma.                                                            |
| `sender_user_id`    | UUID        | Ja      | Tatsächlicher Absender aus dem angemeldeten Benutzerkonto.                                                          |
| `direction`         | Text        | Ja      | `admin_to_employee` oder `employee_to_admin`. Bestimmt, wer die Datei gesendet hat.                                 |
| `original_filename` | Text        | Ja      | Bereinigter Dateiname, beispielsweise `Arbeitsvertrag.pdf`, mit höchstens 180 Zeichen.                              |
| `media_type`        | Text        | Ja      | Erkannter Dateityp aus der zugelassenen Liste.                                                                      |
| `byte_size`         | Ganzzahl    | Ja      | Dateigröße zwischen 1 und 10.485.760 Byte.                                                                          |
| `note`              | Text        | Nein    | Optionale Nachricht mit höchstens 1.000 Zeichen.                                                                    |
| `sent_at`           | Zeitstempel | Ja      | Vom Server gesetzter Versandzeitpunkt.                                                                              |
| `request_id`        | UUID        | Ja      | Kennung einer Sendeanfrage, damit ein erneuter Versuch nach einem Verbindungsabbruch dieselbe Sendung wiederfindet. |

Primärschlüssel ist `id`. `(company_id, id)` ist eindeutig und dient als Bezug für den Dateiinhalt. `(company_id, employee_id)` verweist gemeinsam auf das Personalprofil. `(company_id, sender_user_id, request_id)` ist eindeutig. Indizes nach Firma und Datum sowie nach Firma, Mitarbeiter und Datum unterstützen die Listen.

### `document_contents`

Eine Zeile je Datei. Die Dateidaten liegen für den ersten Ausbauschritt in PostgreSQL getrennt von der Liste.

| Feld          | Typ        | Pflicht | Bedeutung                         |
| ------------- | ---------- | ------- | --------------------------------- |
| `company_id`  | UUID       | Ja      | Firma der zugehörigen Sendung.    |
| `transfer_id` | UUID       | Ja      | Kennung der zugehörigen Sendung.  |
| `file_data`   | Binärdaten | Ja      | Dateiinhalt mit höchstens 10 MiB. |

Der zusammengesetzte Primär- und Fremdschlüssel `(company_id, transfer_id)` ordnet den Inhalt genau einer Sendung derselben Firma zu. Das Backend schreibt Metadaten und Datei in einer Transaktion. Bei einer Wiederholung prüft es, ob Empfänger, Dateidaten und Nachricht zum bereits gespeicherten Vorgang passen. Gesendete Dateien und Metadaten bleiben als Versandnachweis erhalten.

## Archiv, Versandnachweis und Löschprotokoll

`document_transfers` speichert zusätzlich `sender_name` als verpflichtenden Text mit höchstens 200 Zeichen. Der Server übernimmt den Namen aus dem Benutzer- oder Personalprofil beim Versand. Der Zeitpunkt wird in der Firmenzeitzone angezeigt.

`archived_at` ist der Zeitpunkt der Archivierung und `archived_by_user_id` verweist auf den Firmenadmin, der archiviert hat. Beide Felder sind gemeinsam gesetzt oder leer. Firmenadmins können archivieren und wiederherstellen. Archivierte Sendungen verschwinden aus der mobilen Liste und aus der Standardliste im Firmen-Web. Das Firmenarchiv behält den Download.

Superadmins sehen im Dokumentenarchiv die Sendungs-ID, das Personalprofil, die Richtung und die Versand- und Archivzeit. Löschung setzt eine aktuelle Archivversion, das eigene Superadmin-Passwort und einen Löschgrund voraus. Die Löschung entfernt die Sendung und ihren Inhalt in derselben Transaktion und schreibt einen Eintrag mit Akteur, Zeitpunkt und Grund in das bestehende Plattformprotokoll.

## Berechtigungen und Löschregeln

- Aktive Firmenadmins lesen und senden im Kontext ihrer eigenen Firma. Für neue Sendungen wählen sie ein aktives Mitarbeiterprofil derselben Firma.
- Aktive Mitarbeiter lesen und laden ausschließlich Sendungen zum eigenen Personalprofil. Beim Versand in der Mobile-App ist die eigene Firmenadministration der Empfänger.
- Für Superadmins zeigt die Löschvorschau die Anzahl der verknüpften Sendungen. Superadmins dürfen die Versandübersicht einschließlich Betreff, Nachricht, Dateiname und Dateigröße der ausgewählten Firma lesen. Sie versenden keine Nachrichten. Dateiinhalte können weiterhin ausschließlich die beteiligte Firma und der jeweilige Mitarbeiter öffnen.
- Mit der Archivierung eines Mitarbeiters endet sein mobiler Zugriff. Firmenadmins behalten den bisherigen Verlauf. Vorhandene Sendungen sperren die endgültige Löschung des Mitarbeiters oder der Firma, bis der Umgang mit diesen Dateien separat freigegeben ist.

## Prüfablauf

1. Migration für beide Tabellen, Zugriffsschutz und Berücksichtigung in der Löschvorschau ergänzen.
2. Upload, Liste und Download im Firmen-Web und in der Mobile-App anbinden.
3. Beide Versandrichtungen, Uploadgrenzen, Wiederholungen und gesperrte Downloads durch andere Mitarbeiter, Firmen und Plattformkonten prüfen.

## Postfach: Betreff und kompakte Anhänge

Admin und Mitarbeiter können beim Verfassen einen freiwilligen Betreff angeben. Die Oberfläche zeigt keinen Zusatz „optional“. Der Betreff wird mit der vorhandenen Nachricht gespeichert (`Betreff: …`, Leerzeile, Nachrichtentext); dafür werden keine Datenbankfelder oder Berechtigungen geändert. Betreff (höchstens 160 Zeichen) und Nachricht bleiben zusammen auf 1.000 Zeichen begrenzt. Bestehende Nachrichten ohne Betreff werden unverändert angezeigt.

In Admin, Superadmin und Mobile zeigen Listen den Betreff und einen gekürzten Nachrichtenausschnitt. Beim Öffnen erscheint der vollständige Text. Superadmins erhalten ausschließlich die Leseansicht ohne Sendeformular oder Sende-Endpunkt. Authentifizierung und Firmenkontext bleiben erforderlich.

Mobile zeigt PDF- und Bildanhänge als kompakte Dateikarte mit Dateiname, Größe und dem bestehenden App-Button „Öffnen“. Bilder erhalten zusätzlich eine begrenzte Vorschau; PDF-Dateien öffnen oder speichern die Nutzer über die Dateikarte. PDF-Dateien werden beim Laden der Liste nicht automatisch heruntergeladen.

## Freigabe 23.11.2026: Superadmin-Löschung und Firmenanzeige

Der Product Owner hat ausdrücklich freigegeben, dass Superadmins Nachrichten sowohl aus „Sendungen“ als auch aus „Papierkorb“ endgültig für alle Beteiligten entfernen dürfen. Vor der lokalen Anwendung wurde eine vollständige Sicherung erstellt und ihr Inhaltsverzeichnis geprüft.

Migration 0023 erweitert ausschließlich die vorhandene DELETE-Regel auf `document_transfers` auf den jeweils authentifizierten Firmenkontext, unabhängig vom Archivstatus. Es werden keine Tabellen oder Spalten ergänzt. Bestehende Firmen- und Mitarbeiterrechte bleiben erhalten. Der vorhandene Fremdschlüssel löscht ausschließlich den Anhang der betroffenen Nachricht mit; Firma, Personal und andere Daten bleiben bestehen.

Das Backend verlangt weiterhin die aktive Superadmin-Sitzung, das eigene Passwort, einen Löschgrund sowie eine aktuelle Nachrichtenversion. Die Version berücksichtigt Änderungen beider Postfächer. Löschung und vorhandener Audit-Eintrag erfolgen zusammen in einer Transaktion; bei einem Konflikt wird nichts gelöscht. Nachricht und Anhang werden nicht ins Audit-Protokoll kopiert. Die Superadmin-Tabelle und der Bestätigungsdialog zeigen zusätzlich den tatsächlichen Firmennamen und Firmencode aus der bestehenden Firmenzuordnung.

## Unabhängige Superadmin-Ansicht

„Alle Nachrichten“ im Superadmin enthält auch Nachrichten, die Admin oder Mitarbeiter aus ihrem eigenen Postfach entfernt haben. „Papierkorb der Firma“ filtert zusätzlich nach dem Firmenpapierkorb und ist kein eigenes Superadmin-Postfach. Die Tabelle kennzeichnet den Firmenstatus und zeigt die vorhandenen Löschzeitpunkte. Ausschließlich die explizite globale Löschung durch den Superadmin entfernt Nachricht und Anhang aus der Datenbank. Firmenadmins löschen über `/mailbox` weiterhin ausschließlich ihre eigene Ansicht. Für diese Klarstellung wurden keine Tabellen, Datenbankregeln oder Migrationen geändert.
