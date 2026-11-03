# Entwicklung

## Aktueller Stand

Dieses Repository enthält Dokumentation und reservierte Anwendungsordner. Es gibt noch keine Start-, Build- oder Installationsbefehle. Keine package.json, Lockdatei oder Compose-Konfiguration ist bereits funktionsfähig.

## Späterer Arbeitsort

Der Product Owner plant, das Repository nach E:\SaaS zu klonen. Ob der Checkout direkt dort oder unter E:\SaaS\ReluvoAI liegen soll, wird vor dem Klonen geklärt. Die vorhandene Konzept-PDF unter E:\SaaS darf nicht überschrieben werden. Der lokale Python-Goldpreis-Prototyp wird nicht übernommen oder verändert.

## Nächster separat freizugebender Schritt

1. Entwicklungswerkzeuge und vorhandene Umgebung lesend prüfen.
2. Unterstützte Versionen anhand offizieller Quellen prüfen und fixieren.
3. Workspace sowie Typprüfung und Formatierung konfigurieren.
4. React-, React-Native- und NestJS-Grundgerüste erstellen.
5. Lokales PostgreSQL und Migrationswerkzeug einrichten.
6. Reproduzierbaren Start, Healthcheck, Build und relevante Smoke-Tests prüfen.
7. CI mit denselben Prüfungen ergänzen.

Vor der Umsetzung: Mobile-Tooling, ORM und Authentifizierungsgrenze begründet abstimmen. Staging wird erst nach Auswahl von Anbieter, Region und Betriebsverantwortung eingerichtet.

## Plattformen

Android-Entwicklung ist unter Windows vorgesehen. Lokale native iOS-Builds benötigen eine passende macOS-/Xcode-Umgebung; alternativ ist später ein geeigneter Build-Dienst zu wählen. Es ist noch kein iOS-Build nachgewiesen.

## Geheimnisse und Testdaten

Keine Zugangsdaten, Tokens oder echte Personaldaten einchecken. Spätere .env.example enthält ausschließlich Platzhalter. Entwicklung verwendet synthetische Daten.
