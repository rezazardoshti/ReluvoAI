# Mitteilungen für Firmenadmin und Mitarbeiter

Status: am 24.11.2026 ausdrücklich freigegeben („ja du darfst“). Umsetzung mit vorheriger Datensicherung.
Stand: 24.11.2026. Arbeitsverzeichnis: E:/SaaS/ReluvoAI/ReluvoAI-Grundgeruest.
Freigabepflicht: AGENTS.md und docs/database-review.md.

## Bedienung

Admin: Glocke neben dem Namen, Zähler für ungelesene Mitteilungen, kompakte Liste im eigenen Fenster. Mitarbeiter: ausdrücklich keine Glocke und kein zusätzliches Mitteilungs-Postfach; Mitteilungen als Push bei geschlossener App beziehungsweise dezenter Hinweis in der geöffneten App. Persönliche Mitteilungs-Einstellungen bleiben über Mein Konto erreichbar. Kein Benachrichtigungssystem für Superadmin.

Ungelesene Einträge sind erkennbar. Ein Antippen öffnet den zugehörigen, erneut berechtigungsgeprüften Datensatz. Einzelne oder alle sichtbaren Mitteilungen lassen sich als gelesen markieren; Einträge können aus der persönlichen Liste entfernt werden. Das entfernt keine Nachrichten, Zeitbuchungen oder Anträge. Zähler zeigt maximal 99+, die Liste lädt 30 Einträge pro Seite. Keine lange Liste in der Hauptoberfläche.

Beide erhalten Mitteilungs-Einstellungen. Sechs Kategorien sind anfangs eingeschaltet: Nachrichten und Anhänge; Arbeitsplan; Urlaub; Krankmeldung und sonstige Abwesenheit; Zeiterfassung; Profil und Projektzugriff. Ausschalten betrifft neue Mitteilungen, nicht die bereits vorhandene Liste. Mobile zusätzlich: Push einschalten und Ton ein/aus. Push anfangs aus; Betriebssystem-Erlaubnis erst nach bewusster Aktivierung erfragen. Ohne Erlaubnis steht verständlich, wie man die Systemeinstellungen öffnet.

Admin-Glocke und Einstellungen sind unabhängig von nativen Push-Zugängen nutzbar. Am Handy können Einstellungen und Hinweise während geöffneter App in Expo Go geprüft werden. Externe Push-Mitteilungen bei geschlossener App benötigen einen eigenen nativen Build, eine Expo-Projektkennung sowie FCM-/APNs-Konfiguration. Es wird ohne diese Voraussetzungen keine erfolgreiche Push-Aktivierung vorgetäuscht. Browser-Push und Benachrichtigungs-E-Mails sind nicht Teil dieses Schritts.

## Ereignisse und Empfänger

| Ereignis                                                                   | Empfänger                                                                                                                             |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Mitarbeiter sendet Nachricht oder Datei                                    | Berechtigte aktive Firmenadmins                                                                                                       |
| Admin sendet Nachricht oder Datei                                          | Betroffener Mitarbeiter                                                                                                               |
| Arbeitswoche veröffentlicht oder neu veröffentlicht                        | Mitarbeiter mit eigenem Einsatz; bei sichtbarem Teamplan auch aktive Mitarbeiter, die diesen veröffentlichten Firmenplan sehen dürfen |
| Urlaub neu eingereicht, geändert, zurückgezogen oder Stornierung angefragt | Berechtigte aktive Firmenadmins                                                                                                       |
| Urlaub genehmigt, abgelehnt, korrigiert oder Stornierung entschieden       | Betroffener Mitarbeiter                                                                                                               |
| Krankheit oder andere Abwesenheit gemeldet, geändert oder beendet          | Berechtigte aktive Firmenadmins                                                                                                       |
| Firma bearbeitet eine Meldung oder deren Nachweisstatus                    | Betroffener Mitarbeiter                                                                                                               |
| Zeitnachtrag, Korrekturantrag oder begründete Zeitänderung                 | Zuständige Gegenseite                                                                                                                 |
| Admin bestätigt eine Arbeitszeit oder ändert deren Status                  | Betroffener Mitarbeiter                                                                                                               |
| Zugriffsrelevante Profiländerung oder Projektzuordnung                     | Betroffene Gegenseite, innerhalb ihrer bestehenden Rechte                                                                             |

Ein fachlicher Vorgang erzeugt je Empfänger genau einen Hinweis; Nachricht plus Dateianhang erzeugt keine zwei Hinweise. Ein veröffentlichter Wochenplan erzeugt einen Hinweis je Empfänger, nicht pro Schicht. Eigene Handlungen lösen keine zusätzliche Mitteilung an denselben Handelnden aus. Keine Sekunden-, Timer-, Such-, Detailaufruf- oder Formular-Tipp-Ereignisse. Die bestehende fachliche Historie bleibt erhalten; das Mitteilungssystem ist kein zweites Auditprotokoll.

Krankmeldungen benötigen weiterhin keine Genehmigung. Es werden keine neuen Krankheits-Entscheidungszustände eingeführt. Unterstützung durch einen Superadmin kann weiterhin zulässige fachliche Änderungen auslösen; der Superadmin erhält dabei selbst keine Mitteilungen.

## Gemeinsame Zuordnung und Rechte

Neue Tabellen gehören zum Backend-Modul notifications. Alle Daten sind einer Firma zugeordnet. Admin und Mitarbeiter erhalten jeweils eine eigene Liste und eigene Einstellungen.

Ein Empfänger besteht aus recipient_kind (admin oder employee) und genau einer Identität: admin_user_id oder employee_id. Admins werden über die bestehende aktive company_memberships-Zuordnung und die für den Quellbereich geltenden Rechte bestimmt; Mitarbeiter über employees. Keine Mitteilung macht bisher unzugängliche Datensätze sichtbar. Bei Entzug von Zugriff oder Archivierung dürfen Links keine Inhalte preisgeben. Der Server übernimmt Firma und Empfänger aus der geprüften Sitzung, niemals ungeprüft aus dem Request.

Superadmin erhält keine Listen-, Geräte- oder Einstellungs-Endpunkte. Bestehende Firmen-/Mitarbeiter-Löschprozesse dürfen Mitteilungen als abhängige persönliche Komfortdaten bereinigen; sie werden nicht zu einem neuen Löschhindernis.

## Tabelle 1: notifications

Zweck: persönliche Mitteilungsliste und ungelesener Zähler. Erzeugung ausschließlich aus erfolgreichen fachlichen Vorgängen, nie durch direkte Client-Texte.

| Feld           | Typ, Pflicht, Vorgabe           | Bedeutung / Beispiel                                              |
| -------------- | ------------------------------- | ----------------------------------------------------------------- |
| id             | uuid, Pflicht, zufällig erzeugt | Mitteilungs-ID                                                    |
| company_id     | uuid, Pflicht                   | Zugehörige Firma                                                  |
| recipient_kind | text, Pflicht, admin/employee   | Empfängertyp                                                      |
| admin_user_id  | uuid, bedingt Pflicht           | Nur für Firmenadmin                                               |
| employee_id    | uuid, bedingt Pflicht           | Nur für Mitarbeiter                                               |
| category       | text, Pflicht                   | messages/schedule/leave/absence/time/account                      |
| event_key      | varchar(240), Pflicht           | Stabile Ereigniskennung, z.B. document.sent:<uuid>                |
| source_kind    | text, Pflicht, erlaubte Liste   | document/schedule/absence/time/employee/project                   |
| source_id      | uuid, Pflicht                   | Bestehender fachlicher Datensatz                                  |
| title          | varchar(160), Pflicht           | Kurzer serverseitiger Titel                                       |
| body           | varchar(300), Pflicht           | Generische Kurzbeschreibung, keine Nachrichtenkopie oder Diagnose |
| created_at     | timestamptz, Pflicht, now()     | Erzeugung                                                         |
| read_at        | timestamptz, optional, null     | Persönlich gelesen                                                |
| hidden_at      | timestamptz, optional, null     | Aus persönlicher Liste entfernt                                   |
| expires_at     | timestamptz, Pflicht            | Standard: Erzeugung plus 90 Tage                                  |

Primärschlüssel id; zusätzlich eindeutige Kombination Firma, Empfänger und event_key mit getrennten eindeutigen Teilindizes für Admin und Mitarbeiter. Index für Liste nach Empfänger/Erzeugung/ID sowie für ungelesene sichtbare Einträge und Ablaufbereinigung. Eine CHECK-Regel erzwingt genau eine passende Empfängeridentität und gültige Kategorien/Quellarten. read_at/hidden_at dürfen nicht vor created_at liegen.

Beziehungen: company_id zur Firma, für Admin (company_id,admin_user_id) zur vorhandenen Firmenmitgliedschaft und für Mitarbeiter (company_id,employee_id) zum Mitarbeiter. CASCADE bei tatsächlicher Löschung dieser Zuordnung; bloßes Archivieren ändert keine fachlichen Datensätze. source_kind/source_id ist eine serverseitig validierte Referenz, kein frei vorgebbarer Link. Nach endgültiger Löschung der Quelle wird der Hinweis neutral als nicht mehr verfügbar behandelt oder bereinigt.

RLS: Lesen und Markieren ausschließlich durch den eigenen aktiven Empfänger innerhalb der Firma. Nur read_at und hidden_at dürfen Empfänger ändern; Inhalt, Quellverweis und Empfänger bleiben unveränderlich. Erzeugung über den nach bestehender Fachberechtigung freigeschalteten Backend-Transaktionskontext. Kein Superadmin-Leseweg. Gleichzeitiges Als-gelesen-Markieren ist idempotent, bereits gelesene Einträge werden nicht wieder ungelesen. Die fachliche Historie bleibt die maßgebliche Historie.

## Tabelle 2: notification_preferences

Zweck: je Empfänger und Firma eine einfache persönliche Einstellung, ohne Firmenfreischaltung.

| Feld                        | Typ, Pflicht, Vorgabe         | Bedeutung                                  |
| --------------------------- | ----------------------------- | ------------------------------------------ |
| id                          | uuid, Pflicht                 | Einstellungs-ID                            |
| company_id                  | uuid, Pflicht                 | Firma                                      |
| recipient_kind              | text, Pflicht, admin/employee | Empfängertyp                               |
| admin_user_id / employee_id | uuid, genau eines Pflicht     | Eigener Empfänger wie in notifications     |
| messages_enabled            | boolean, Pflicht, true        | Nachrichten und Dateien                    |
| schedule_enabled            | boolean, Pflicht, true        | Veröffentlichte Pläne                      |
| leave_enabled               | boolean, Pflicht, true        | Urlaubsvorgänge                            |
| absence_enabled             | boolean, Pflicht, true        | Krankmeldung und andere Abwesenheiten      |
| time_enabled                | boolean, Pflicht, true        | Zeitnachträge, Änderungen und Prüfstatus   |
| account_enabled             | boolean, Pflicht, true        | Profil und Projektzugriff                  |
| push_enabled                | boolean, Pflicht, false       | Nur Mitarbeiter: externe Push-Mitteilungen |
| sound_enabled               | boolean, Pflicht, true        | Ton für erlaubte mobile Push-Mitteilungen  |
| version                     | integer, Pflicht, 1           | Schutz vor gleichzeitigem Überschreiben    |
| updated_at                  | timestamptz, Pflicht, now()   | Letzte Änderung                            |

Primärschlüssel id; eindeutige Teilindizes je Admin-/Mitarbeiter-Empfänger. Beziehungen und Empfänger-CHECK wie notifications, CASCADE bei wirklicher Löschung. Admin push_enabled muss false sein. Fehlt eine Zeile, gelten dieselben Standardwerte; Registrierung oder bestehende Anträge werden deshalb nicht blockiert.

RLS: nur eigene Einstellungen lesen/ändern. Server akzeptiert nur die aufgeführten Schalter und die bisherige version. Versionskonflikt meldet verständlich, dass neu geladen werden muss. Keine beliebigen JSON-Felder oder globale Plattform-Einstellungen. Bestehende Protokolle/Auditdaten werden durch Abschalten nicht beeinflusst.

## Tabelle 3: notification_devices

Zweck: nur die freiwillig aktivierten iPhone-/Android-Geräte einem angemeldeten Mitarbeiter sicher zuordnen. Kein Admin-Browsergerät.

| Feld            | Typ, Pflicht, Vorgabe       | Bedeutung                                                             |
| --------------- | --------------------------- | --------------------------------------------------------------------- |
| id              | uuid, Pflicht               | Geräte-ID des Servers                                                 |
| company_id      | uuid, Pflicht               | Aktuelle Firma                                                        |
| employee_id     | uuid, Pflicht               | Aktuell angemeldeter Mitarbeiter                                      |
| session_id      | uuid, Pflicht               | Bestehende employee_mobile_sessions-Sitzung                           |
| installation_id | uuid, Pflicht               | Zufällige, im geschützten App-Speicher gehaltene Installationskennung |
| expo_push_token | varchar(256), Pflicht       | Vom nativen Push-Dienst erhaltenes Gerätetoken                        |
| platform        | text, Pflicht, ios/android  | Betriebssystem                                                        |
| created_at      | timestamptz, Pflicht, now() | Erste Registrierung                                                   |
| updated_at      | timestamptz, Pflicht, now() | Aktualisierung                                                        |
| disabled_at     | timestamptz, optional, null | Abmeldung, Erlaubnisentzug oder ungültiges Token                      |

Primärschlüssel id. Aktive installation_id und aktives expo_push_token jeweils eindeutig, damit ein gemeinsam genutztes Gerät nicht versehentlich Mitteilungen eines früheren Kontos erhält. Index company_id/employee_id/session_id für Abmeldung und Widerruf.

Beziehungen: Firma, bestehender Mitarbeiter über (company_id,employee_id), bestehende Sitzung über session_id, jeweils CASCADE bei tatsächlicher Löschung. Eine neue Prüfregel auf dieser neuen Tabelle erzwingt die Übereinstimmung von Sitzung, Firma und Mitarbeiter; bestehende Tabellen brauchen dafür keine neuen Felder oder Eindeutigkeitsregeln.

RLS: Registrierung und Abschaltung nur über die aktuelle eigene mobile Sitzung. Tokens werden weder anderen Mitarbeitern noch Admin oder Superadmin angezeigt. Neuanmeldung und Konto-/Firmenwechsel entfernen eine alte aktive Gerätebindung derselben Installation, bevor neue Nachrichten versandt werden. Fremde Geräte werden nicht anhand einer frei eingegebenen Token-ID übernommen. Abmeldung, Session-Widerruf und DeviceNotRegistered deaktivieren die Zustellung. Ein Push-Worker prüft vor Versand zusätzlich die aktive Sitzung und die aktuelle Einstellung.

## Tabelle 4: notification_deliveries

Zweck: zuverlässiger Push-Versand ohne Netzwerkanfrage innerhalb einer fachlichen Speicherung. Ausfall des Push-Diensts lässt keine Nachrichten oder Urlaubsentscheidungen verloren gehen.

| Feld            | Typ, Pflicht, Vorgabe        | Bedeutung                                                  |
| --------------- | ---------------------------- | ---------------------------------------------------------- |
| id              | uuid, Pflicht                | Zustellauftrag                                             |
| company_id      | uuid, Pflicht                | Firma                                                      |
| notification_id | uuid, Pflicht                | Zugehöriger eigener Hinweis                                |
| device_id       | uuid, Pflicht                | Zugehöriges aktiviertes Gerät                              |
| state           | text, Pflicht, pending       | pending/sending/accepted/receipt_ok/retry/failed/cancelled |
| attempts        | integer, Pflicht, 0          | Begrenzte Versuche                                         |
| available_at    | timestamptz, Pflicht, now()  | Nächster zulässiger Versuch                                |
| lease_id        | uuid, optional, null         | Reservierung eines Workers                                 |
| locked_until    | timestamptz, optional, null  | Ablauf einer Worker-Reservierung                           |
| ticket_id       | varchar(256), optional, null | Rückmeldung des Expo-Push-Diensts                          |
| last_error_code | varchar(80), optional, null  | Begrenzter technischer Fehlercode, keine privaten Inhalte  |
| created_at      | timestamptz, Pflicht, now()  | Einreihung                                                 |
| updated_at      | timestamptz, Pflicht, now()  | Letzte Verarbeitung                                        |
| expires_at      | timestamptz, Pflicht         | Versand spätestens 24 Stunden nach Ereignis                |

Primärschlüssel id, UNIQUE(notification_id,device_id), Indizes state/available_at und state/locked_until sowie auf Ablauffrist. Referenzen zu notifications und notification_devices einschließlich company_id mit entsprechenden neuen zusammengesetzten Schlüsseln innerhalb der neuen Tabellen, CASCADE bei Löschung. Eine Prüfregel auf den neuen Tabellen stellt zusätzlich sicher, dass Gerät und Hinweis zum selben Mitarbeiter gehören.

Zugriff nur durch eng begrenzte Backend-Erzeugung und den Zustell-Worker, nicht durch Nutzer-Endpunkte. Keine allgemeine neue Leseberechtigung auf Sitzungs-, Nachrichten- oder Abwesenheitstabellen. Notwendige Prüf-/Workerfunktionen werden auf ihre Aufgabe und Rückgabefelder begrenzt. Kein Superadmin-Zugriff.

SKIP LOCKED und ablaufende Reservierungen verhindern Doppelverarbeitung mehrerer API-Prozesse. Temporäre Fehler werden mit wachsendem Abstand höchstens fünfmal erneut versucht; Einstellungen/Abmeldung werden jeweils erneut geprüft. Ungültige Tokens werden abgeschaltet. akzeptiert/receipt_ok bedeutet nur eine Bestätigung des Push-Systems, niemals, dass die Person die Mitteilung gelesen hat. Netzwerkzustellung kann nicht exakt-einmal garantiert werden; eindeutige Aufträge und die Mitteilungs-ID vermeiden zusätzliche Einträge und helfen bei der Anzeige-Deduplizierung. Keine unbegrenzten Schleifen.

## Integration, Löschverhalten und Integrität

- Vier neue Tabellen plus ihre Indizes, RLS-Regeln, Prüf-/Workerfunktionen und Registrierung in der Migration. Keine neuen Felder in bestehenden Fachtabellen.
- Mitteilung und Zustellauftrag entstehen in derselben Datenbanktransaktion wie der erfolgreiche Vorgang. Zurückgerollte Vorgänge oder wiederholte identische Requests erzeugen keine neuen Hinweise.
- Bestehende Firmengrenzen und bereichsspezifische Personalrechte gelten bei Erzeugung, Anzeige und Öffnen. Keine Zusendung privater Daten an unberechtigte Admins.
- Empfänger wird aus dem aktuellen fachlichen Gegenüber bestimmt, keine vom Client frei gewählte Empfängerliste.
- Push enthält nur generischen Titel, generischen Hinweis und die Mitteilungs-ID. Keine Diagnosen, Krankheitsgründe, Namen, Nachrichteninhalte, Dateinamen, GPS-Punkte oder Zugangsdaten auf dem Sperrbildschirm.
- Zähler/Listen werden beim Öffnen, bei App-Rückkehr und im aktiven Zustand regelmäßig aktualisiert; keine dauernden Anfragen einer geschlossenen App. Push-Öffnen führt nach Zugangsprüfung zum richtigen Bereich; ungültige Ziele zeigen eine neutrale Meldung.
- Aufbewahrung: persönliche Hinweise 90 Tage; technische Zustellaufträge höchstens sieben Tage nach Abschluss; abgeschaltete Geräte nach 30 Tagen entfernen. Originalnachrichten, Arbeitszeiten, Abwesenheiten und deren Historien bleiben nach ihren bisherigen Regeln erhalten.
- Firmen-/Mitarbeiter-Löschvorschau und Löschvorgänge berücksichtigen die neuen abhängigen Komfortdaten. Keine heimliche Erweiterung fachlicher Löschrechte.
- Vor Anwendung der neuen Migration lokale Datensicherung; angewendete Migrationen 0001–0028 bleiben unverändert.
- Bestehende Daten starten ohne nachträglich erzeugte historische Hinweise. Keine Flut alter Mitteilungen nach Freischaltung.

## Prüfungen vor Aktivierung

Berechtigungs-/Firmentrennung, Superadmin-Ausschluss, doppelte Requests, Transaktions-Rollback, Kategorien, gelesene/entfernte Hinweise, gleichzeitige Einstellungen und Zähler prüfen. Gerätewechsel, Abmeldung, ungültige Tokens, Retry und mehrere Worker mit kontrollierten Testdaten prüfen. Externe echte Push-Tests erst mit freigegebenem Testgerät und eingerichteten Zugangsdaten; keine Mitteilungen an echte Mitarbeiter als Test.

## Offizielle technische Quellen

- Expo Push-Einrichtung: https://docs.expo.dev/push-notifications/push-notifications-setup/
- Expo Go und Push-Grenzen: https://docs.expo.dev/push-notifications/what-you-need-to-know/
- Zustellung, Rückmeldungen und DeviceNotRegistered: https://docs.expo.dev/push-notifications/sending-notifications/

## Offene Voraussetzungen / Abgrenzung

Die Datenbankumsetzung wurde am 24.11.2026 ausdrücklich freigegeben und als Migration 0029 nach Sicherung angewendet. Für reale Handy-Push-Mitteilungen fehlen im vorhandenen Projekt weiterhin eigene native App-Kennungen, Expo-Projekt und Push-Zugangsdaten. Die Admin-Glocke und mobile Hinweise während geöffneter App sind davon unabhängig umsetzbar. Ein externer Build oder Store-Upload wird durch diese Datenbankfreigabe nicht automatisch ausgelöst.

## Präzisierung des Product Owners\n\n24.11.2026: Keine Glocke auf dem Handy. Nur Mitteilungen und deren Einstellungen; die Glocke mit Zähler gehört ausschließlich in die Admin-Oberfläche. Diese Präzisierung ersetzt die ursprünglich vorgeschlagene mobile Glocke. Die gesonderte Datenbankfreigabe wurde anschließend ausdrücklich erteilt.\n

Freigabepräzisierung: Die Admin-Glocke zählt ungelesene Hinweise und öffnet die Liste; Auswahl führt zum zugehörigen Eintrag. Mobile bleibt ohne Glocke. Die Ereignisanbindung erfolgt transaktional durch gezielte Trigger auf bestehenden Ereignis-/Vorgangstabellen; keine bestehenden Spalten werden verändert. Zeitnachträge verwenden zusätzlich die Quellart backfill.\n

## Umsetzungs- und Prüfstand 24.11.2026

- Migration 0029 angewendet; 0001–0028 unverändert. Vollständige Sicherung: .local/reluvoai-before-0029-1795516964722.dump (10.692.058 Bytes).
- Neue Ereignis-Trigger erzeugen Hinweise transaktional für Nachrichten/Anhänge, veröffentlichte Arbeitswochen, Abwesenheitsereignisse, Zeitkorrekturen/-nachträge/-prüfstatus, Profiländerungen und Projektzuordnungen.
- Admin-Glocke, ungelesener Gesamtzähler, persönliche Einstellungen und direkte Aufrufe implementiert. Einstellungen zusätzlich in den Firmeneinstellungen erreichbar.
- Mobil ohne Glocke: dezenter Hinweis in der geöffneten App und Einstellungen unter Mein Konto. Push-Integration ist vorbereitet, Aktivierung in Expo Go ausdrücklich gesperrt statt eines falschen Erfolgs.
- Serverseitiger Push-Versand bleibt ohne NOTIFICATION_PUSH_ENABLED=true ausgeschaltet. Für echten Versand werden ein eigenes Expo-Projekt, native App-Kennungen, FCM-/APNs-Zugänge und eine eigene installierte Test-App benötigt. Optionaler EXPO_PUSH_ACCESS_TOKEN gehört ausschließlich in die private Server-Umgebung.
- Erfolgreiche Rollback-Prüfung: Nachrichtenereignis, Duplikate, private Inhalte, RLS und Firmenwechsel, Zähler, Zielöffnung, gelesen, Versionskonflikte, Kategorieabschaltung, Gerätezuordnung, Lease/Wiederholung/ungültiges Token, Sitzungswiderruf, Arbeitsplan und vorhandene Abwesenheits-/Zeitereignisse.
- Erfolgreiche Live-API-Leseprüfung mit ausschließlich neu erzeugten, anschließend entfernten synthetischen Sitzungen: Admin/Mobile, Einstellungen, Anmeldungspflicht, fremde Firma, fehlender Plattform-Endpunkt, CSRF-Schutz und gefilterter Nachrichtendirektaufruf. Keine echten Zugangstokens gelesen und keine Test-Pushes versandt.
- API-Build und Typprüfung für Company, Platform und Mobile erfolgreich. Android- und iOS-Prüfexport erfolgreich; Admin, Superadmin, beide APIs und Expo-Vorschau lokal erreichbar.
- Die Anregung zu zusätzlichen Bereichszählern wurde empfohlen. Die API liefert bereits counts byCategory; weitere sichtbare Bereichszähler sind eine noch nicht bestätigte Ergänzung und nicht als bereits implementiert auszugeben.

Folgemigration 0030 korrigiert ausschließlich den Mitteilungsempfänger bei übernommenen Mitarbeiternachträgen und vermeidet einen zusätzlichen vorläufigen Hinweis bei direkten Admin-Nachträgen. Der gezielte Regressionstest läuft mit zurückgerollten Daten; beide Migrationen sind wiederholt erfolgreich angewendet. Kategorie- und Push-Schalter gehören zum eigenen Zugang; die Aktivierung setzt mindestens ein eigenes freigegebenes Gerät voraus.\n

Reproduzierbarer lokaler Sicherheitstest: pnpm --filter @reluvoai/api test:notifications. Der Test verweigert Produktionsumgebungen und nichtlokale Datenbanken, arbeitet ausschließlich in einer zurückgerollten Transaktion und verschickt keine echten Mitteilungen.\n
