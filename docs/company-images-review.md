# Firmenlogo und Mitarbeiterfoto

Die Umsetzung der beiden Bildtabellen und ihrer Zugriffsregeln wurde nach Vorstellung des Datenmodells beauftragt. Sie steht in Migration 0005.

## Bedienung

Die Firmenregistrierung erhält im ersten Schritt einen freiwilligen Logo-Upload mit Vorschau. Nach der Registrierung kann ein aktiver Firmenadmin das Logo unter **Einstellungen → Firmenlogo** ergänzen, ersetzen oder entfernen. Im angemeldeten Firmenbereich erscheint das Logo der gewählten Firma. Ohne Logo erscheinen Firmenname und Initialen. Die Stammdaten des Firmenprofils kann der verantwortliche Firmenadmin bearbeiten.

Berechtigte Personaladmins können im Mitarbeiterprofil ein Foto hochladen, ersetzen oder entfernen. Ohne Foto erscheinen Initialen. Der Mitarbeiter kann in der Mobile-App nur sein eigenes Foto sehen. Die Übersicht der Mitarbeiter bleibt eine kompakte Liste.

## Tabellen und Zugriffe

| Neue Tabelle              | Felder und Beziehungen                                                                                                                                                                                                                               | Rechte                                                                                                                                                          |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `company_logos`           | `company_id` als Primärschlüssel und Verweis auf `companies.id`, `image_data` für das geprüfte Bild, `updated_at`, `updated_by_user_id` als Verweis auf `users.id`. Pro Firma höchstens ein Logo.                                                    | Bei der Registrierung speichert das Backend das Logo zusammen mit genau der neuen Firma. Danach können nur aktive Admins dieser Firma lesen und bearbeiten.     |
| `employee_profile_photos` | `company_id` und `employee_id` als zusammengesetzter Primärschlüssel und gemeinsamer Fremdschlüssel auf `employees(company_id,id)`, `image_data`, `updated_at`, `updated_by_user_id` als Verweis auf `users.id`. Pro Mitarbeiter höchstens ein Foto. | Nur berechtigte Personaladmins derselben Firma können lesen und bearbeiten. Mitarbeiter können ausschließlich ihr eigenes Foto über den mobilen Zugang abrufen. |

Die Bilddaten werden getrennt von Profilen und Listen in PostgreSQL gespeichert. Das Backend nimmt JPEG, PNG und WebP mit höchstens 5 MB und 16 Megapixeln an, prüft das tatsächliche Format und speichert eine WebP-Version mit höchstens 512 × 512 Pixeln und 256 KiB. Es entfernt eingebettete Metadaten. Beim Abruf prüft das Backend jedes Mal die Sitzung und die Firmen- oder Mitarbeiterzuordnung. Mit der freigegebenen Personalverwaltung in der Plattform können Superadmins Fotos im Mitarbeiterprofil der ausgewählten Firma verwalten.

Beim Entfernen oder Ersetzen eines Bildes wird die bisherige Version in der aktiven Datenbank gelöscht. Der bestehende geschützte Löschvorgang für Firmen wird um beide Bildtabellen erweitert. Seine Vorschau zeigt, welche Bilder betroffen sind. Ein Fehler lässt die vollständige Firmenlöschung zurückrollen. Bestehende Firmen und Mitarbeiter erhalten bei der Migration keine Bilddatensätze.
