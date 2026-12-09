# Personal und mobiler Mitarbeiterzugang

Schritt 1 wurde am 06.11.2026 nach Vorstellung des überarbeiteten [Datenmodells](employee-app-review.md) freigegeben. Die Implementierung ergänzt Migration 0003. Die historischen Migrationen 0001 und 0002 bleiben unverändert.

## Bedienung

Im Firmen-Web unter Personal legt ein berechtigter Admin einen Mitarbeiter an. Die Personal-ID wird innerhalb der Firma ab 100000 vergeben und bleibt unverändert. Das Profil kann zunächst als Entwurf ohne Konto bestehen. Über Zugang ausgeben bestätigt der Admin sein eigenes Passwort und erhält Firmencode, Personal-ID und Mitarbeiterpasswort zur persönlichen Übergabe. Die Ausgabe ist später nicht erneut abrufbar; das Passwort bleibt bis zur Änderung oder Zurücksetzung gültig. Der Mitarbeiter muss es nicht ändern.

Die Mobile-App verwendet Firmencode, Personal-ID und Passwort. Nach der Anmeldung stehen persönliches Profil, Kontaktbearbeitung, Beschäftigungsdaten, freiwilliger Passwortwechsel und Sitzungsverwaltung bereit. Firmen-Web- und Plattform-Sitzungen werden dort nicht akzeptiert. Mitarbeiter erhalten keinen Admin-Dashboardzugang. Firmenadmins erhalten durch ihre Firmenrolle keine Plattformberechtigung.

Vertragliche Stunden werden in Minuten gespeichert und als Wochen- oder Monatsstunden angezeigt. Beschäftigungsarten sind Vollzeit, Teilzeit, Minijob, Praktikum, Ausbildung, Werkstudent und Sonstige. Zeiträume dürfen sich nicht überschneiden. Eine Änderung ab einem Stichtag erfolgt durch Beenden der alten Periode und Anlage der neuen. Korrekturen benötigen einen Grund.

## Lokale Einrichtung

1. Vorhandenes PostgreSQL mit `pnpm db:up:windows` starten.
2. Erst nach bestandenen Integrationstests `pnpm db:migrate` ausführen. Das Skript prüft die Fingerabdrücke bereits angewendeter Migrationen.
3. API und Firmen-Web über die vorhandenen Entwicklungsskripte starten.
4. Für Mobile `apps/mobile/.env.example` nach `.env` übernehmen und `EXPO_PUBLIC_API_URL` auf die vom Gerät erreichbare API setzen. Diese Variable ist öffentlich und darf keine Geheimnisse enthalten. Produktiv ist HTTPS erforderlich.
5. `pnpm dev:mobile:device` startet Expo für einen Gerätetest. Die API-Bindung 127.0.0.1 ist auf einem echten Handy nicht erreichbar; eine ausdrücklich eingerichtete lokale Netzwerkverbindung oder Testumgebung ist notwendig. Eine erfolgreiche Bundle-Erstellung ersetzt keinen iOS-/Android-Gerätetest.

Sitzungstokens liegen im geschützten Betriebssystemspeicher mittels expo-secure-store. Passwörter werden dort nicht gespeichert. Die Sitzung läuft nach sieben Tagen ab; das Passwort bleibt gültig. Passwortänderung, Reset, Mitarbeiterstatusänderung und Gerätewiderruf entziehen betroffene Sitzungen. Firmen-/Benutzersperren werden auf jeder Anfrage geprüft.

Für einen Gerätetest im gleichen vertrauenswürdigen WLAN kann aus dem Repository `node apps/api/scripts/mobile-local-proxy.mjs` gestartet werden. Die Verbindung lauscht auf Port 3001 und leitet ausschließlich mobile Endpunkte an die lokal laufende API auf Port 3000 weiter. Aus den ausgegebenen Adressen die WLAN-Adresse des Entwicklungsrechners auswählen und als EXPO_PUBLIC_API_URL in der ignorierten Mobile-.env setzen. Danach Expo neu starten. Plattform- und Firmen-Web-Endpunkte werden über diesen Port nicht weitergeleitet. Diese HTTP-Testverbindung ist kein Produktionshosting; sie wird mit Beenden des Prozesses geschlossen. Ein echtes Gerät und gegebenenfalls eine passende lokale Firewallfreigabe sind zum Test erforderlich.

## Verifizierter Entwicklungsstand

Am 06.11.2026 bestehen alle 28 API-Tests ohne übersprungene Tests. Die Migration 0003 ist auf der lokalen Entwicklungsdatenbank angewendet. API-, Firmen-Web- und Mobile-Typprüfung sowie Firmen-Web-Build und Android-/iOS-JavaScript-Exports wurden erfolgreich ausgeführt. API, Firmen-Web und Plattform-Web antworten lokal erfolgreich; unangemeldete Zugriffe auf die geschützten Sitzungsendpunkte werden abgewiesen. Gerätetest und vollständige visuelle Prüfung sind dadurch nicht ersetzt.

## Noch folgende Fachschritte

Projekt-/Bereichszeiten, Pausen, Zeitkonten, Urlaub, manuelle Lohnangaben, Fotos und Personalunterlagen sind noch nicht implementiert. Die jeweiligen Tabellen werden vor ihrer Umsetzung gesondert vorgestellt. Es werden keine fiktiven Zeiten oder Lohnwerte angezeigt. Die Personalbasis und ihre IDs dienen später allen Fachmodulen als gemeinsame Referenz.
