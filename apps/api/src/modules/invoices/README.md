# Rechnungen

Reservierte Modulgrenze für die getrennte Entwicklung. Noch keine Fachendpunkte, Tabellen oder Geschäftsaktionen implementiert. Datenmodell und fachlicher Umfang werden vor Umsetzung gesondert freigegeben.

Datenverantwortung: Rechnungsabläufe und unveränderliche Belegdaten.

Öffentliche Modulverträge: Bestätigte Projekt-/Kundendaten als eigene historische Belegsicht.

Geplante Schichten: API → Application → Domain → Infrastructure. Veröffentlichte Commands, Queries und versionierte Ereignisse bilden die Grenze; fremde Modultabellen werden nicht direkt beschrieben. Identität, Firmenkontext und technische Infrastruktur werden über gemeinsame, autorisierte Schnittstellen verwendet.

Für jede spätere Geschäftsaktion sind aktive Firma, aktive Mitgliedschaft, konkrete Berechtigung und erforderliche Modulfreischaltung im Backend zu prüfen. Eine sichtbare Kachel ist keine Freigabe.
