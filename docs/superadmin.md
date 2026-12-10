# SaaS-Plattform und Superadmin-Zugang

Status: fünf Tabellen und Plattformumfang durch Product Owner ausdrücklich freigegeben. Umsetzung zunächst lokal; keine öffentliche Bereitstellung.

## Umfang

Anmeldung/Abmeldung, verpflichtender Wechsel des Startpassworts, Dashboard mit echten Zählwerten, Superadminliste, Einladungen, Sperren/Entsperren, Rechteentzug/Wiederherstellung und seitenweises Aktivitätsprotokoll. Firmenregistrierung, Mandantenverwaltung, E-Mail-Versand, Passwort-Vergessen-Ablauf und MFA sind eigene Folgeschritte. Personal und Zeiterfassung bleiben geplante Pflichtmodule.

## Freigegebene Daten

| Tabelle                    | Felder und Zweck                                                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| users                      | UUID id, eindeutige normalisierte email, password_hash, status active/blocked, must_change_password, created_at, updated_at                |
| platform_admins            | user_id als Primär-/Fremdschlüssel, granted_by/granted_at, revoked_by/revoked_at                                                           |
| platform_sessions          | UUID id, user_id, eindeutiger token_hash, created_at, expires_at, revoked_at                                                               |
| platform_admin_invitations | UUID id, email, eindeutiger token_hash, invited_by, created_at, expires_at, accepted_at, revoked_at                                        |
| platform_audit_events      | UUID id, actor_user_id, action, target_type, target_id, outcome, created_at, details als begrenztes JSON-Objekt; derzeit nur leeres Objekt |

Alle Tabellen sind global, ohne Firmenzuordnung. Pflichtwerte, Statusprüfungen, Fremdschlüssel mit Löschsperre und Ablaufprüfungen stehen in apps/api/db/0001-platform.sql. Benutzer und Rechte werden gesperrt beziehungsweise widerrufen. Es gibt keine Löschfunktion. Audit-Fremdschlüssel und Akteursangaben enthalten keine Passwörter oder Token.

Indizes: E-Mail-/Token-Eindeutigkeit, Sitzungen je Benutzer/Ablauf, Einladungen je E-Mail/Ablauf/Ersteller, Audit nach Zeitpunkt/ID und Akteur. Einladungen sind nur einmal nutzbar; erneut einladen widerruft vorherige offene Einladungen derselben Adresse.

## Lokal starten

Voraussetzungen: Workspace-Abhängigkeiten installiert, Docker Desktop mit Linux-Engine gestartet.

1. pnpm setup:local — erzeugt zufällige lokale Datenbankgeheimnisse in ignorierten .env-Dateien. Vorhandene Dateien werden nicht überschrieben.
2. pnpm db:up — PostgreSQL 18.6 auf 127.0.0.1:55432, persistentes Docker-Volume reluvoai_reluvoai_postgres.
3. pnpm db:migrate — atomare, wiederholbar geprüfte Migration 0001; Versionsfingerabdruck im Tabellenkommentar, keine weitere Tabelle. Geänderte bestehende Migrationen werden abgelehnt.
4. Einmalig den ersten Superadmin mit dem Bootstrap-Skript einrichten. E-Mail ist das einzige Argument; Passwort wird über stdin übergeben. Keine Passwörter als Kommandozeilenargumente verwenden. Der Befehl verweigert jede weitere Ersteinrichtung, sobald eine Superadminzuordnung besteht.
5. pnpm dev:api und pnpm dev:platform in getrennten Terminals starten. Plattform: http://127.0.0.1:5173.

Beim ersten Login muss das Startpasswort geändert werden. Danach mit dem neuen Passwort anmelden. Ein Passwortwechsel beendet alle Sitzungen einschließlich der aktuellen. Neue Passwörter benötigen 12–128 Zeichen.

## Sicherheitsregeln

- Passwort-Hashing mit Node-scrypt, N=131072, r=8, p=1, zufälligem Salt; Token mit 256 Bit Zufall und SHA-256 nur für zufällige Token. Keine Klartextgeheimnisse in Tabellen, Logs oder Git.
- Zufällige serverseitige Sitzungen gelten acht Stunden. HttpOnly/SameSite=Strict-Cookie, Pfad /v1/platform. In Produktion Secure und HTTPS für PLATFORM_URL erforderlich. Keine Tokens in localStorage.
- Jede schreibende HTTP-Anfrage benötigt den exakt konfigurierten Origin. Keine pauschale CORS-Freigabe. Jeder Backend-Anwendungsfall prüft Sitzung, aktives Konto, aktive Plattformberechtigung und erforderlichen Passwortwechsel erneut.
- Zugangsänderungen werden durch transaktionsgebundene PostgreSQL-Advisory-Locks serialisiert. Der letzte aktive Superadmin kann weder gesperrt noch seiner Rechte beraubt werden. Sperren/Rechteentzug widerrufen auch Sitzungen und offene Einladungen des Betroffenen.
- Aktivierungslinks sind 24 Stunden gültig und werden nur bei Erstellung im Klartext angezeigt. Das URL-Fragment wird beim Öffnen entfernt; Token gehen nicht als URL-Parameter an den Server. Kein automatischer E-Mail-Versand.
- Anmelde-/Passwort-/Aktivierungsversuche: 30 je IP in 15 Minuten; sonstige Schreibzugriffe 300 je IP in 15 Minuten. Begrenzte In-Memory-Zähler und maximal zwei parallele Passwortberechnungen. Diese Begrenzung gilt pro API-Prozess; vor Mehrinstanzbetrieb ist eine gemeinsame Begrenzung erforderlich. Proxy-Vertrauen ist nicht pauschal aktiviert.
- Lokale API-Rolle reluvo_app ist kein Datenbankeigentümer und erhält auf Audit nur SELECT/INSERT; auf übrigen freigegebenen Tabellen SELECT/INSERT/UPDATE. Migrationen laufen separat als Eigentümer. Die API besitzt keinen öffentlichen Bootstrap-Endpunkt.
- Datenbank bleibt beim Stoppen erhalten. Kein automatisches Löschen oder Zurücksetzen vorhandener Daten. Backup/Restore und öffentliche Produktivbereitstellung sind noch separat einzurichten.

## Tests

pnpm test:api führt die bestehenden API-Tests aus. Mit TEST_DATABASE_URL werden zusätzlich die PostgreSQL-Integrationstests ausgeführt. pnpm test:platform verlangt diese Variable ausdrücklich. Tests erzeugen und entfernen nur ihr eigenes zufällig benanntes Schema in der angegebenen Testdatenbank; Entwicklungsdaten werden nicht geleert. GitHub CI verwendet dafür einen kurzlebigen PostgreSQL-Service.

Geprüft werden unter anderem fehlende Rechte, Origin-Prüfung, Startpasswortwechsel, Cookie-Eigenschaften, Einmaligkeit/Ablauf/Widerruf von Einladungen, sofortiger Sitzungsentzug, parallele Selbstsperren, Audit-Ausgaben und Rate-Limit.

## Produktion

Web und API müssen hinter demselben HTTPS-Origin bereitgestellt werden; /v1/platform wird an NestJS weitergeleitet. Die Vite-Proxykonfiguration dient nur der lokalen Entwicklung. TLS, Hosting, Domains, E-Mail, MFA, Wiederherstellungsprozess und Betriebsüberwachung sind mit dieser lokalen Umsetzung nicht veröffentlicht oder eingerichtet.

## Technische Referenzen

- [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [PostgreSQL Transaktionssperren](https://www.postgresql.org/docs/18/explicit-locking.html)

## Windows-Alternative bei ausgefallenem Docker

Offizielle PostgreSQL-18.6-Windows-Binärdateien von [EDB](https://www.enterprisedb.com/download-postgresql-binaries) liegen lokal unter .local/pgsql (bin, lib und share aus dem Archiv). Sie werden nicht eingecheckt. Nach pnpm setup:local startet pnpm db:up:windows eine native Instanz mit Passwortauthentifizierung auf 127.0.0.1:55432 und erhält bestehende Daten. pnpm db:migrate und die API-Konfiguration funktionieren unverändert. pnpm db:stop:windows stoppt nur diese Instanz. Daten liegen in .local/postgres-data, das Serverprotokoll in .local/postgres.log. Docker und die Windows-Alternative dürfen nicht gleichzeitig denselben Port verwenden. Die Windows-Instanz ist kein automatisch gestarteter Systemdienst.

Für automatisierte lokale Ersteinrichtung unterstützt das Bootstrap-Skript alternativ --password-hash-file mit einem vorbereiteten scrypt-Hash. Die Datei muss außerhalb von Git liegen und anschließend entfernt werden. Sie enthält kein Klartextpasswort. pnpm test:platform:local richtet die getrennte lokale Testdatenbank ein und führt die vollständigen API-Tests aus.

## Lokaler Nachweis

Die Umsetzung wurde mit PostgreSQL 18.6 unter Windows geprüft: elf API-/Datenbanktests ohne ausgelassene Tests; vollständige Browserprüfung von Anmeldung, Startpasswortwechsel, Dashboard, Einladung und Aktivierung, Sperren/Entsperren, Audit, Kontobereich, Modulübersicht und Abmeldung. Desktop und 390-Pixel-Ansicht wurden auf horizontales Überlaufen geprüft. Produktionsbuild und Typprüfung der Plattform sind erfolgreich. Die erweiterten GitHub-Prüfungen müssen nach dem nächsten Push separat nachgewiesen werden.
