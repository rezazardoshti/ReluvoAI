# Automatische Prüfungen auf GitHub

## Status und Aktivierung

Der Workflow .github/workflows/ci.yml ist lokal vorbereitet. Ein tatsächlicher GitHub-Lauf ist erst nach Commit und Push nachgewiesen. GitHub Actions muss für das Repository verfügbar und aktiviert sein.

Auslöser: Push nach main, Pull Request mit Ziel main und manueller Start über Actions. Ein Push auf einen anderen Branch ohne Pull Request startet diesen Workflow nicht.

## Prüfbereiche

| GitHub-Prüfung   | Inhalt                                                                        |
| ---------------- | ----------------------------------------------------------------------------- |
| Format und Typen | Formatierung, Typprüfung aller vorhandenen Pakete und Expo-SDK-Kompatibilität |
| Web und API      | Builds beider React-Webanwendungen sowie API-Build und vier API-Tests         |
| Mobile (android) | Android-JavaScript-/Asset-Export                                              |
| Mobile (ios)     | iOS-JavaScript-/Asset-Export                                                  |

Web/API und beide Mobile-Läufe beginnen erst nach erfolgreichen allgemeinen Prüfungen. Fehler brechen den jeweiligen Job ab; überholte Läufe desselben Branches oder Pull Requests werden abgebrochen.

## Reproduzierbare Umgebung

- Ubuntu 24.04 als GitHub-Runner.
- Node.js 24.22.2 aus .node-version; diese Datei aktualisiert keine lokale Installation automatisch.
- pnpm 10.33.0 aus packageManager in package.json.
- Installation mit --frozen-lockfile --ignore-scripts, wie beim lokal geprüften Grundgerüst.
- Paketcache über die Lockdatei; node_modules wird je Job frisch aufgebaut.
- Actions auf verifizierte vollständige Commit-SHAs fixiert; Kommentare nennen die Release-Versionen.

Die lokale Node.js-Version bleibt unverändert. Der erste GitHub-Lauf prüft zusätzlich Linux und Node 24.22.2. Lokale Ergebnisse unter Node 22.14.0 ersetzen diesen Nachweis nicht.

Die Expo-Paketprüfung gleicht die direkten Abhängigkeiten mit den offiziellen Empfehlungen für das installierte SDK ab und benötigt Netzwerkzugriff. Diese Empfehlungen können sich ändern; es findet keine automatische Aktualisierung statt. Die anschließenden Mobile-Exporte laufen offline mit den installierten Paketen. Die Build-Versionen bleiben durch die Lockdatei fixiert. Dies ist keine Prüfung auf Sicherheitslücken.

## Grenzen

Keine PostgreSQL-Services, Datenbank, Tabellen, Migrationen, Cloud-Zugangsdaten, Deployments oder Store-Veröffentlichungen. Es werden keine Build-Artefakte veröffentlicht. Die Mobile-Läufe sind JavaScript-/Asset-Prüfexporte ohne Bytecode, keine nativen APK-/IPA-Builds oder Gerätetests.

Der Workflow nutzt nur Lesezugriff auf Repository-Inhalte und benötigt keine selbst angelegten Secrets. Eine Branch-Schutzregel wurde nicht eingerichtet. Pflichtprüfungen vor dem Merge können nach dem ersten erfolgreichen GitHub-Lauf separat konfiguriert werden.

## Lokal prüfen

Vom Repository-Hauptordner:

```powershell
pnpm format:check
pnpm typecheck
pnpm build:web
pnpm test:api
pnpm check:mobile
pnpm bundle:mobile
```

Die fachlichen Befehle waren bereits in den jeweiligen Umsetzungsschritten erfolgreich. Änderungen an ihren Aufrufen und an der Workflow-Struktur werden gezielt geprüft. Die GitHub-spezifische Ausführung ist nach dem Push im Actions-Bereich zu kontrollieren.

## Fehler behandeln

Im fehlgeschlagenen Job den ersten fehlerhaften Schritt öffnen. Eine veraltete Lockdatei lokal mit der festgelegten pnpm-Version aktualisieren und gemeinsam mit package.json übertragen. Fehler nicht durch --no-frozen-lockfile oder continue-on-error verdecken.
