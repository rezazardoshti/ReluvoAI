# ReluvoAI Unternehmenswebsite

Diese Anwendung enthält die Website für reluvoai.com. Das Firmenportal und der Superadmin besitzen eigene Releases.

- Lokal: `pnpm --filter @reluvoai/brand-web start`
- Test: `pnpm --filter @reluvoai/brand-web test`
- Kontakt: Der Server verarbeitet `POST /kontakt/senden` und stellt Nachrichten an das feste Ziel `reluvoai@gmail.com` zu. Die lokale Dateivorschau öffnet das E-Mail-Programm.

Für ein eigenes Release die Dateien dieses Verzeichnisses aus dem geprüften Git-Commit zusammen mit der im Workspace-Lockfile fixierten Nodemailer-Version archivieren. Das VPS-Skript `deploy/publish.sh` prüft die Prüfsumme, richtet die eigene Nginx- und Systemd-Konfiguration ein und prüft nach dem Wechsel beide Portale und die API. Es ändert keine Datenbank.

Das SMTP-Profil liegt auf dem VPS unter `/etc/reluvoai/brand`. `deploy/configure-mail.py` übernimmt bei der Einrichtung ausschließlich den vorhandenen ReluvoAI-Mailabsender, den SMTP-Host und dessen Passwort in das getrennte Profil. Systemd stellt das Passwort nur dem Website-Prozess zur Verfügung. Beim Start prüft der Prozess die SMTP-Anmeldung, ohne eine Nachricht zu versenden.
