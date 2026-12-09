# Aktuelle Entscheidung: vorhandenes Mitarbeiterfoto verwenden

Am 24.11.2026 hat der Product Owner präzisiert: Der als Firmenadmin zugeordnete Mitarbeiter hat bereits ein Foto in Personal. Genau dieses vorhandene Foto soll den Initialen-Platzhalter im Header ersetzen. Ohne Foto bleibt die gesamte bisherige Darstellung erhalten; Name und Rolle bleiben sichtbar.

Es wird keine neue Tabelle angelegt, kein Bild dupliziert und kein zusätzlicher Uploadbereich geschaffen. Die Zuordnung erfolgt ausschließlich über bestehende company_id, user_id und aktive Admin-Mitgliedschaft, niemals über ähnliche Namen oder E-Mail-Adressen. Ein eigener, angemeldeter Leseaufruf liefert nur das eigene verknüpfte Mitarbeiterfoto der ausgewählten Firma. Bestehende Tabellen, Felder, RLS-Regeln und Migrationsdateien bleiben unverändert.

Die folgende frühere Planung ist ausdrücklich verworfen und wird nicht umgesetzt:

---

# Persönliches Admin-Foto und aufklappbare Einstellungen

Stand: 24.11.2026. Status: Entwurf; Datenbank-Erweiterung noch nicht freigegeben.
Aktives Projekt: E:/SaaS/ReluvoAI/ReluvoAI-Grundgeruest.

## Sichtbares Verhalten

Die Admin-Einstellungen werden in zunächst geschlossene, einzeln aufklappbare Bereiche gegliedert: Mein Konto, Firmenprofil, Firmenlogo und Mitteilungen. Eingaben bleiben beim Zuklappen erhalten; Speichern erfolgt weiterhin ausdrücklich. Firmenprofil und Firmenlogo behalten ihre bestehenden Rechte und APIs. Erfolgshinweise verschwinden nach fünf Sekunden.

Im Bereich Mein Konto kann jeder angemeldete Firmenadmin sein eigenes Foto auswählen, als Vorschau ansehen, hochladen, ersetzen oder entfernen. Das Foto erscheint im Header anstelle der bisherigen Initialen-/Namensdarstellung. Name und Rolle bleiben als zugängliche Beschriftung beziehungsweise beim Darüberfahren erkennbar. Ohne Foto erscheint genau die bisherige Darstellung mit Initialen und Name.

Das persönliche Foto ist vom Firmenlogo und von Mitarbeiterfotos getrennt. Es gehört zum eigenen Admin-Zugang und wird bei dessen mehreren Firmen gleich dargestellt. Der Superadmin erhält keinen Zugriff auf fremde persönliche Admin-Fotos. Mitarbeiter-App und vorhandene Mitarbeiterfotos bleiben unverändert.

## Neue Tabelle: admin_profile_photos

Zweck: ausschließlich das persönliche Foto eines Firmenadmins speichern. Keine Änderung bestehender Benutzer-, Firmen- oder Personalfelder.

| Feld       | Typ / Pflicht / Vorgabe                     | Bedeutung                                                                           |
| ---------- | ------------------------------------------- | ----------------------------------------------------------------------------------- |
| user_id    | uuid, Pflicht, Primärschlüssel              | Bestehender Benutzer, dem das Foto gehört                                           |
| image_data | bytea, Pflicht, 1 bis 262144 Bytes          | Geprüftes, normalisiertes WebP-Foto, höchstens 256 KB                               |
| revision   | uuid, Pflicht, zufällig bei jedem Speichern | Schutz gegen gleichzeitiges Überschreiben, auch nach Löschen und erneutem Hochladen |
| updated_at | timestamptz, Pflicht, clock_timestamp()     | Zeitpunkt der letzten Änderung                                                      |

Primärschlüssel user_id bildet zugleich den benötigten eindeutigen Index. Pro Benutzer höchstens ein Foto. revision ist nicht vom Client frei festlegbar; der Server erzeugt bei jeder Speicherung einen neuen Wert.

Beziehung: user_id verweist auf users(id), ON DELETE CASCADE. Beim endgültigen Löschen des zugehörigen Benutzerkontos wird nur das abhängige Foto mitgelöscht. Es entsteht kein neues Löschhindernis. Die abgesicherten vorhandenen Firmen-/Benutzer-Löschprüfungen berücksichtigen diese neue abhängige Komforttabelle; fachliche Löschrechte werden nicht erweitert.

Kein company_id: Das ist ausdrücklich ein persönliches Bild desselben Admin-Zugangs, keine Firmeninformation. Zugriff setzt dennoch eine gültige, bestätigte Firmen-Websitzung mit mindestens einer aktiven ADMIN-Zuordnung voraus. Die Rolle EMPLOYEE oder eine Plattform-Sitzung allein genügt nicht. Der Verlust aller aktiven Admin-Zugänge sperrt den Fotozugriff, ohne andere Kontodaten zu ändern.

## Rechte und Integrität

- RLS aktiv und erzwungen. Nur der eigene authentifizierte Benutzer darf sein Foto lesen, neu anlegen, ersetzen oder löschen.
- Es gibt ausschließlich einen eigenen API-Pfad ohne vom Client wählbare Benutzer-ID. Das Backend setzt die Identität aus der bestehenden geprüften Sitzung.
- Schreibzugriffe prüfen zusätzlich den Web-Ursprung und die aktuelle revision. Erste Anlage nur, wenn kein Foto existiert; Ersetzen/Löschen nur bei passender revision. Veraltete Fenster überschreiben kein neueres Bild.
- Kein Superadmin-Leseweg, keine öffentliche Bild-URL und keine Freigabe über Mitarbeiterrouten.
- Upload: JPEG, PNG oder WebP bis 5 MB; vorhandene serverseitige Bildprüfung wiederverwenden, tatsächlichen Inhalt prüfen, Metadaten entfernen und auf die bestehende sichere Bildgröße normalisieren. Gespeichert wird ausschließlich das normalisierte Bild.
- Keine Passwörter, Kontaktdaten oder ursprünglichen Dateinamen zusätzlich speichern. Keine neue Mitteilung über die eigene Fotoänderung.
- Vor Anwendung vollständige Datensicherung; bestehende Migrationen 0001–0030 bleiben unverändert. Neue additive Migration, keine Umdeutung von Mitarbeiterfotos oder Firmenlogos.

## API und Oberflächen

GET /v1/company/account/photo liefert ausschließlich eigenes Bild und revision.
POST /v1/company/account/photo speichert eigenes Bild mit erwarteter revision.
DELETE /v1/company/account/photo entfernt ausschließlich eigenes Bild bei passender revision.

Die Firma muss bei der Foto-API nicht vom Nutzer ausgewählt werden. Ein gültiger eigener Admin-Zugang reicht. Im Header wird nur das eigene bereits geprüfte Foto verwendet, keine extern geladene URL.

## Prüfumfang

Upload, Ersetzen, Entfernen, falsche Dateiformate, Größengrenze, Metadaten-Normalisierung und veraltete revision prüfen. Ausschluss nicht angemeldeter, fremder, reiner Mitarbeiter- und reiner Plattformzugänge prüfen. RLS als eingeschränkter Anwendungsrolle testen. Eigene synthetische Prüfsitzungen verwenden, keine echten Zugangstokens auslesen. Kopfzeilen-Fallback und Bedienung der aufklappbaren Bereiche prüfen.

## Freigabestatus

Die aufklappbare Gestaltung benötigt keine neue Tabelle und wird unabhängig umgesetzt.
Für admin_profile_photos einschließlich Rechte, Revision, eigener API und notwendiger Einbindung in den vorhandenen Löschablauf ist nach AGENTS.md und docs/database-review.md noch eine ausdrückliche Freigabe erforderlich.

Umgesetzt und geprüft: eigener Lesezugriff über bestehende Admin-Sitzung und Mitarbeiter-Verknüpfung; vorhandenes Foto ersetzt nur die Initialen, Name und Rolle bleiben unverändert. Bei Fotoänderung oder Rückkehr ins Browserfenster wird das eigene Bild aktualisiert. Der Fallback ohne Foto und die Firmen-/Benutzertrennung wurden mit zurückgerollten Prüfdaten geprüft. Keine neue Tabelle und keine Migration angewendet.\n
