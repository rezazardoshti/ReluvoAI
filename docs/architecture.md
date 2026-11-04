# Architektur

Status: Zielbild mit umgesetztem Workspace und zwei React-Webgrundgerüsten. Das technische API-Grundgerüst ist angelegt. Das Expo-Mobile-Grundgerüst ist angelegt; fachliche Berechtigungen sind noch nicht implementiert.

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

ORM, Authentifizierungsansatz, Mobile-Tooling, Paketversionen, Hosting und Job-System. Der pnpm-Workspace mit TypeScript-Basis und Formatierung ist eingerichtet; Die beiden Webgrundgerüste sind angelegt; API und Mobile haben technische Grundgerüste; Infrastruktur folgt separat.
