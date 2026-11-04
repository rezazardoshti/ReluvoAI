# ReluvoAI API

NestJS-Grundgerüst mit eigener System-/Health-Komponente. Keine Datenbank, kein ORM, keine Migrationen, Anmeldung oder Fachmodule.

## Lokal starten

Vom Repository-Hauptordner:

```powershell
pnpm dev:api
```

TypeScript kompiliert das Backend; tsc-watch startet es nach erfolgreicher Kompilierung und bei Änderungen neu. Ohne .env-Datei gelten lokale Vorgaben.

| Adresse                            | Inhalt                        |
| ---------------------------------- | ----------------------------- |
| http://127.0.0.1:3000/v1/health    | Anwendung erreichbar          |
| http://127.0.0.1:3000/docs         | Interaktive API-Dokumentation |
| http://127.0.0.1:3000/openapi.json | OpenAPI-Vertrag               |

Der Healthcheck ist ein Liveness-Check: Er bestätigt weder Datenbankverbindung noch produktive Betriebsbereitschaft oder Mandantentrennung.

## Konfiguration

Optional apps/api/.env.example nach apps/api/.env kopieren. Vorhandene Betriebssystemvariablen haben Vorrang. Nach Änderungen an .env den Entwicklungsserver neu starten. Die .env-Datei wird relativ zum API-Paket gefunden, nicht relativ zu einem beliebigen Aufrufordner.

| Variable         | Vorgabe     | Regel                                            |
| ---------------- | ----------- | ------------------------------------------------ |
| NODE_ENV         | development | development, test oder production                |
| API_HOST         | 127.0.0.1   | Gültige IP-Adresse; Standard nur lokal           |
| API_PORT         | 3000        | Ganze Zahl von 1 bis 65535                       |
| API_DOCS_ENABLED | true        | true oder false; in production immer deaktiviert |

Ungültige Werte verhindern den Start. Es gibt keine Datenbankvariablen. Ein belegter Port führt zum Fehler, nicht zu einem stillen Portwechsel.

## Prüfen und bauen

```powershell
pnpm typecheck:api
pnpm test:api
```

Die API-Tests bauen zuerst und prüfen Konfiguration, echte HTTP-Antworten, OpenAPI-Vertrag und deaktivierte Dokumentation im Produktionsmodus. Testserver nutzen freie lokale Ports und werden anschließend geschlossen.

`pnpm build:api` baut die API. `pnpm --filter @reluvoai/api start` startet danach den kompilierten Stand. Build und Watch verwenden TypeScript 5.9.3 und tsc-watch 7.2.1; eine NestJS-CLI ist nicht erforderlich.

## Modulgrenzen

src/app.module.ts setzt technische Module zusammen. src/health enthält den Systemendpunkt. Spätere Fachmodule folgen den dokumentierten Grenzen in packages/backend-modules. Vor Datenbank- oder Tabellenänderungen ist die Tabellenprüfung durch den Product Owner verbindlich.
