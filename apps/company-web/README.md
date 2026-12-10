# ReluvoAI Firmen-Web

Öffentliche Startseite, Firmenregistrierung, lokale Bestätigung, eigene Anmeldung und geschütztes Dashboard sind getrennte Bereiche. Pflichtfelder tragen einen Stern und werden auch im Backend geprüft.

Lokal: pnpm dev:company auf http://127.0.0.1:5174. Der Proxy /v1/company verbindet die Anwendung mit dem NestJS-Backend. COMPANY_API_TARGET kann den lokalen Zielserver ändern.

Fach-Apps liegen in getrennten Verzeichnissen unter src/features und werden einzeln nachgeladen. Ihre Geschäftsfunktionen sind in Vorbereitung; keine Kachel erteilt eine Modulbuchung oder Backend-Berechtigung.

[Einrichtung und Firmenabläufe](../../docs/company-onboarding.md), [freigegebenes Datenmodell](../../docs/company-registration-review.md), [Modularchitektur](../../docs/modular-apps.md). E-Mail-Versand und öffentliche Vertragsbestätigung sind noch nicht eingerichtet.
