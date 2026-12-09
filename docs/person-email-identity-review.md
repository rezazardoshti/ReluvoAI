# Persönliches Konto und E-Mail-Zuordnung

Status: Tabellenentwurf am 14.11.2026 ausdrücklich freigegeben.

## Bereits vorhanden

Der Firmenname steht im Admin als Text. Das Geburtsdatum wird im mobilen Profil aus den gespeicherten Personaldaten angezeigt.

## Regeln

Eine bestätigte E-Mail gehört zu einem persönlichen Konto. Dieses darf mehrere Firmenzuordnungen besitzen, je Firma aber nur ein Personalprofil. Auch deaktivierte Profile werden nicht zu einer anderen Person umgedeutet. Eine Wiedereinstellung verwendet das vorhandene Profil. Abweichende Namen oder Geburtsdaten lösen einen Prüfhinweis aus, keine automatische Zusammenführung. Namensgleichheit ist kein Identitätsnachweis. Der Inhaber bestätigt neue Firmenzuordnungen per E-Mail. Firmenadmins erfahren keine fremden Firmennamen oder Personaldaten. Ein Admin darf keine globalen Personendaten anderer Firmen überschreiben.

## Vorgeschlagene Tabellen

### person_identities (neu)

Zweck: globale Personenidentität unabhängig von der Beschäftigung. Felder: id UUID Primärschlüssel; user_id UUID optional, eindeutig, Verweis auf users mit Löschschutz; first_name und last_name Text erforderlich; date_of_birth Datum optional; created_at und updated_at Zeitstempel; version Ganzzahl für konkurrierende Änderungen. Kein eindeutiger Index auf Namen und Geburtsdatum: verschiedene Menschen können identische Daten besitzen. Globale Daten sind ausschließlich über berechtigte Anwendungsfälle sichtbar. Identitätskorrekturen werden geprüft und protokolliert.

### person_email_addresses (neu)

Zweck: eindeutige Zuordnung einer bestätigten Adresse. Felder: id UUID Primärschlüssel; person_id UUID erforderlich, Verweis mit Löschschutz; email normalisierter Text plattformweit eindeutig; verified_at Zeitstempel erforderlich; created_at Zeitstempel. Ein eindeutiger Index verhindert konkurrierende Vergaben. Offene Anfragen reservieren keine bestätigte Identität und verschaffen keinen Zugriff. Änderung oder Freigabe einer alten Adresse erfolgt erst nach bestätigtem Wechsel und Prüfung bestehender Firmenzuordnungen; keine automatische Neuvergabe beim Deaktivieren eines Mitarbeiters.

### person_link_requests (neu)

Zweck: sichere Bestätigung einer Firmenzuordnung. Felder: id UUID Primärschlüssel; employee_id und company_id mit gemeinsamem Fremdschlüssel zum Personalprofil; person_id optional, mit Löschschutz; email Text; token_hash eindeutiger Text (kein Klartextcode); expires_at Zeitstempel; consumed_at optionaler Zeitstempel; created_at Zeitstempel; requested_by_user_id Fremdschlüssel auf users. Ablaufzeit und einmalige Verwendung werden transaktional geprüft, Versandversuche begrenzt. Ein Antrag aktiviert noch keinen Zugriff. Löschung beim endgültigen Löschen des betreffenden Personalprofils; abgelaufene Anträge nach festzulegender kurzer Aufbewahrungsfrist entfernen.

### employees (Erweiterung)

Optionales person_id UUID mit Löschschutz auf person_identities. Eindeutiger Index auf company_id und person_id für zugeordnete Profile. Zusätzlich eindeutige normalisierte Kontakt-E-Mail je Firma, sofern vorhanden; auch bei deaktivierten Profilen. Bestehende Firmenrechte, Beschäftigungsdaten und Personal-IDs bleiben erhalten. Zuordnung erst nach Bestätigung. Mobile darf nur die eigene Identität lesen; Änderungen laufen über die bestätigte Zuordnung. Admins können Vorschläge bearbeiten, aber keine fremde Identität übernehmen.

## Einführung und Sicherheit

Vorher Datenbanksicherung und reine Bestandsprüfung auf Dubletten. Keine automatische Zusammenführung oder Löschung vorhandener Konten. Konflikte werden zur Prüfung gemeldet. Bestehende Passwörter und Sitzungen bleiben bis zu einer ausdrücklich bestätigten Kontoumstellung getrennt. Gemeinsame Personenidentität ist kein automatischer Zugriff auf alle Firmen: nur bestätigte und aktive Firmenzuordnungen berechtigen. Sperren einer einzelnen Beschäftigung wirken nur dort; globale Kontosperren bleiben separat. Die Einführung benötigt Tests für parallele Anfragen, E-Mail-Wechsel, Wiederanstellung, Namenskorrekturen, abgelaufene Bestätigungen und firmenübergreifende Rechte.

## Abgrenzung

Die reine Prüfung von Vorname, Nachname und Geburtsdatum reicht nicht aus. Die freigegebene technische Einführung ist mit Migration 0017 umgesetzt. Eine Umstellung auf ein gemeinsames Passwort ist ein eigener, ausdrücklich zu bestätigender Migrationsschritt; bestehende Zugänge werden nicht stillschweigend zusammengeführt.

## Umsetzungshinweise

Bestehende Benutzer-IDs und Passwörter werden nicht zusammengeführt. Die neue Personen-ID verbindet bestätigte Profile. Die vorhandene Code-Bestätigung bestätigt gleichzeitig die Firmenzuordnung; die E-Mail nennt die Firma. Abgelaufene Zuordnungsanfragen werden bei neuen Anfragen nach 30 Tagen entfernt. Alte bestätigte Adressen bleiben der Person vorbehalten, damit kein Firmenadmin sie einer anderen Person zuweisen kann. Die globale Korrektur von Identitätsdaten bleibt ein ausschließlich geprüfter Superadmin-Vorgang.

## Prüfung am 14.11.2026

16 Integrationstests bestanden, einschließlich gleicher Person bei zwei Firmen, Dubletten innerhalb einer Firma, abweichender Personendaten, paralleler Anlage, getrennten Firmensperren, E-Mail-Wechsel, Superadmin-Korrektur und abgelaufener Bestätigung. Codeprüfungen von Admin, Superadmin und Mobile erfolgreich. Vor Migration geprüfte Sicherung unter `.local/reluvoai-before-0017-1794654130579.dump`. Bestandsvergleich: 6 Personalprofile, 5 Zugangsdaten, 4 Beschäftigungszeiträume und 7 Firmenzuordnungen unverändert.
