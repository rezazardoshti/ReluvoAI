# Entwicklung

## Aktueller Stand

Dokumentation, pnpm-Workspace, TypeScript und Prettier sind eingerichtet. Die SaaS-Plattform enthält eine echte Superadmin-Anmeldung und Verwaltung mit PostgreSQL. Firmen-Web und Expo-Mobile bleiben Grundgerüste. Der ursprüngliche GitHub-Lauf war erfolgreich; die erweiterten PostgreSQL-Prüfungen sind nach dem nächsten Push nachzuweisen.

## Werkzeuge

| Werkzeug   | Fixierter oder geprüfter Stand                                   |
| ---------- | ---------------------------------------------------------------- |
| Node.js    | Lokal 22.14.0; Workspace erlaubt 22 ab 22.14.0 oder 24 ab 24.3.0 |
| pnpm       | 10.33.0 über packageManager festgelegt                           |
| TypeScript | 5.9.3                                                            |
| Prettier   | 3.9.10                                                           |

Node 24 LTS ist die Empfehlung für die nächste vereinheitlichte Umgebung; es wurde keine systemweite Aktualisierung vorgenommen. TypeScript und Prettier sind reine Entwicklungsabhängigkeiten. Das Mobile-Paket verwendet gemäß Expo-Empfehlung TypeScript 6.0.3; die gemeinsame Werkzeugbasis sowie Web und API bleiben bei 5.9.3.

## Installation und Prüfungen

Im Repository-Hauptordner:

```powershell
pnpm install --frozen-lockfile
pnpm typecheck
pnpm format:check
```

`pnpm check` führt beide Prüfungen aus. `pnpm format` formatiert unterstützte Textdateien. Unter PowerShell kann alternativ jeweils `pnpm.cmd` verwendet werden, falls die Skriptausführung eine .ps1-Datei blockiert.

Die Typprüfung erfasst die Formatierungskonfigurationen sowie beide Webanwendungen. API und Mobile haben eigene TypeScript-Konfigurationen. Neue Pakete benötigen eigene typecheck-Skripte.

## Webanwendungen starten

Vom Repository-Hauptordner in zwei getrennten Terminals:

```powershell
pnpm dev:platform
```

Plattform-Web: http://127.0.0.1:5173

```powershell
pnpm dev:company
```

Firmen-Web: http://127.0.0.1:5174

Beenden jeweils mit Strg+C. Die Server lauschen nur auf der lokalen Adresse; belegte Ports führen zu einem Fehler statt zu einem stillen Portwechsel.

`pnpm build:web` prüft und baut beide Webanwendungen. Plattform-Web verwendet das Backend für Anmeldung und Verwaltung. Firmen-Web bleibt eine ungeschützte Grundvorschau ohne gespeicherte Firmendaten. Eine öffentliche Produktivbereitstellung ist noch nicht eingerichtet.

Der GitHub-Workflow ist lokal vorbereitet. Auslöser, Prüfumfang und die noch offene Ausführung auf GitHub sind in [ci.md](ci.md) dokumentiert.

## API starten

```powershell
pnpm dev:api
```

Healthcheck: http://127.0.0.1:3000/v1/health

API-Dokumentation: http://127.0.0.1:3000/docs

OpenAPI: http://127.0.0.1:3000/openapi.json

`pnpm test:api` baut und prüft die API. Der Healthcheck bestätigt nur die laufende Anwendung; er prüft keine Datenbank. Details zu Konfiguration und Tests stehen in [apps/api/README.md](../apps/api/README.md).

Vor Datenbank- und Tabellenänderungen gilt die [Tabellenprüfung](database-review.md).

## Mobile starten

```powershell
pnpm dev:mobile
```

Expo startet lokal auf Port 8081. Für Expo Go auf einem Gerät im gleichen WLAN stattdessen `pnpm dev:mobile:device` verwenden und den angezeigten QR-Code scannen. Der lokale Standard lässt sich nicht von einem anderen Gerät erreichen.

`pnpm typecheck:mobile` prüft den Code. `pnpm check:mobile` prüft die Expo-Paketversionen. `pnpm bundle:mobile` exportiert Android- und iOS-JavaScript und Assets; es erzeugt keine APK/IPA. Native Geräte- und Store-Builds sind noch nicht nachgewiesen. Details: [Mobile-Anleitung](../apps/mobile/README.md).

## Checkout

Aktueller vorbereiteter Checkout: ReluvoAI-Grundgeruest im bisherigen Arbeitsbereich. Er wurde vom Product Owner nach GitHub übertragen. Der geplante spätere Arbeitsort unter E:\SaaS bleibt unverändert offen. Vor dem Klonen Zielordner klären und die vorhandene Konzept-PDF nicht überschreiben.

Der lokale Python-Goldpreis-Prototyp wird weder übernommen noch verändert.

## Mobile und Datenbank

Android Studio/SDK wurden bei der Prüfung nicht an den üblichen Orten gefunden; adb war nicht im PATH. Java ist vorhanden, die Version wurde nicht erfolgreich ermittelt. Docker und Compose sind installiert; ein betriebsbereiter Docker-Dienst wurde noch nicht nachgewiesen.

Native iOS-Builds benötigen eine geeignete macOS-/Xcode-Umgebung oder einen später auszuwählenden Build-Dienst. Kein Android-/iOS-Build ist bisher nachgewiesen.

## Geheimnisse und Daten

Keine Zugangsdaten, Tokens oder echten Personaldaten einchecken. Die Datei apps/api/.env.example enthält ausschließlich lokale Vorgaben, keine Geheimnisse. Entwicklung verwendet synthetische Daten.

## SaaS-Plattform mit Datenbank

Die freigegebene Superadmin-Plattform benötigt PostgreSQL. Einrichtung, nativer Windows-Start als Docker-Alternative, einmaliger erster Zugang und Sicherheitsregeln stehen in [Superadmin-Plattform](superadmin.md). pnpm test:platform:local verwendet eine getrennte lokale Testdatenbank und isolierte Testschemas. Echte Konten werden dabei nicht gesperrt oder verändert.

## Prüfungen auf Rechnern mit wenig freiem Arbeitsspeicher

Die vollständigen Web-Typprüfungen verwenden den im Workspace festgelegten TypeScript-Compiler mit 512 MB maximalem JavaScript-Heap. Die Typprüfung von Bibliotheken bleibt aktiviert; es wird kein skipLibCheck gesetzt. Die rekursive Workspace-Typprüfung läuft nacheinander. Diese Begrenzung betrifft nur den Prüfprozess, nicht die Webanwendung oder den API-Server.
