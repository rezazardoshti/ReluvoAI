# 0007: Firmenzugang und getrennte Fach-Apps

Status: durch Product Owner am 05.11.2026 ausdrücklich freigegeben: Erweiterung von users und companies, company_memberships, company_sessions, company_email_verifications, referral_codes, company_referrals gemäß vorgelegtem Tabellenentwurf.

Firmen-Web trennt öffentliche Startseite, Registrierung und Anmeldung vom geschützten Arbeitsraum. Die Superadmin-Plattform verwaltet dieselben Firmen über eigene berechtigte Endpunkte. Mitarbeiter erhalten keinen Firmen-Webzugang allein aus ihrer Mitarbeiterrolle.

Die Fachbereiche bleiben getrennt entwickelbare Module innerhalb eines modularen Monolithen. Eigene Frontend-Einstiege und veröffentlichte Modulverträge bereiten spätere getrennte Pakete vor. Zusätzliche Microservices und deren Betriebsumgebung werden jetzt nicht eingeführt.

Lokale Registrierung enthält einen ausdrücklich lokalen Bestätigungslink. Öffentliche Registrierung bleibt bis Versandkonfiguration und echten Vertragsdokumenten geschlossen. Empfehlungscodes und freie Namen werden erfasst und zugeordnet; Bonusbeträge und Auszahlungen sind nicht freigegeben.

Einrichtung: [Firmenzugang](../company-onboarding.md). Modulgrenzen: [Getrennte Apps](../modular-apps.md).
