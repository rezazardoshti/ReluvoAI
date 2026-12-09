# Architektur

Status: Zielbild mit umgesetztem Workspace und zwei React-Webgrundgerüsten. Die API enthält das freigegebene Plattformmodul für Superadmin-Anmeldung und Verwaltung. Das Expo-Mobile-Grundgerüst ist angelegt; Firmen- und mobile Fachberechtigungen sind noch nicht implementiert.

## Anwendungen und Datenfluss

Die beiden React-Webanwendungen und die React-Native-App sprechen ausschließlich mit dem NestJS-Backend. Kein Client erhält direkten Datenbankzugang. PostgreSQL speichert fachlich verbindliche Daten.

Das Backend bleibt ein modularer Monolith. API und späterer Worker verwenden dieselben Modulverträge; der Worker ist ein eigener Prozess und kein eigener fachlicher Dienst.

## Modulgrenzen

Backend-Module besitzen vier Schichten: API, Application, Domain und Infrastructure. Domain-Code hängt nicht von Frontends oder externen Anbietern ab. Direkte Schreibzugriffe auf Tabellen anderer Module sind ausgeschlossen. Kommunikation erfolgt über öffentliche Schnittstellen und bei Bedarf versionierte Ereignisse. Outbox und Wiederholungsschutz werden mit den ersten relevanten Abläufen umgesetzt, nicht als leere Infrastruktur vorgezogen.

Gemeinsame Basis: Identität, Firmen, Mitgliedschaften, Berechtigungen, Modulfreischaltungen und Audit.
Pflichtmodule: Personal und Zeiterfassung.
Optionale Fachmodule: Projekte, Planung, Abwesenheiten, Chat, Dokumente, Partner, Angebote, Ausschreibungen, Kundenrechnungen und erweiterte Analytics.

## Firmentrennung

Ziel: company_id auf mandantenbezogenen Daten, geprüfter Firmenkontext in jedem Anwendungsfall, zusammengesetzte Fremdschlüssel und zusätzliche PostgreSQL-RLS. Globale Konten und Modulkatalog sind bewusste Ausnahmen. Transaktionskontext darf bei Verbindungspooling nicht auf Folgeanfragen übergehen. ORM und RLS-Verfahren sind noch auszuwählen und durch Integrationstests nachzuweisen.

Superadminzugriffe benötigen eigene autorisierte Anwendungsfälle und Audit; ein Clientparameter erzeugt keinen Bypass.

## API und spätere Agenten

HTTP-Verträge werden mit OpenAPI dokumentiert. Clients werden daraus generiert; ORM-Modelle werden nicht an Frontends exportiert. Fachliche Regeln und Rechte liegen in den Backend-Anwendungsfällen.

KI-Agenten erhalten später explizit begrenzte Identitäten und denselben Firmen-, Rollen- und Modulprüfungen unterliegende Funktionen. Kein direkter Datenbankzugriff, keine impliziten Superadminrechte. Konkrete Agentenprotokolle und Freigaberegeln bleiben offen.

## Gestaltung

Originales ReluvoAI-Logo, Violett und Weiß. Gemeinsame Designwerte statt erzwungener identischer Komponenten für Web und Mobile. Farben sind nie das einzige Statussignal.

## Noch offen

Hosting, Job-System, Firmenanmeldung, Firmen-RLS und weitere Fachmodule bleiben offen. Plattformanmeldung verwendet serverseitige PostgreSQL-Sitzungen und Cookies; die fünf freigegebenen Tabellen werden mit versioniertem SQL und pg verwaltet. Ein ORM ist dafür nicht erforderlich. Expo-Mobile, pnpm-Workspace, Webgrundgerüste und CI sind eingerichtet. Einrichtung und Grenzen: [Superadmin-Plattform](superadmin.md).

## Firmenzugang und getrennte Apps

Öffentliche Firmenseiten sind von der geschützten Firmen-App getrennt. Firmen- und Plattform-Sitzungen besitzen eigene Cookies und Backend-Anwendungsfälle. Eine gemeinsame technische Datenbankkomponente und Sicherheitshelfer liegen unter apps/api/src/shared. [Getrennte Fach-Apps](modular-apps.md) beschreibt deren Weiterentwicklung und spätere Paketangebote. [Firmenzugang](company-onboarding.md) dokumentiert die freigegebene Anbindung.
