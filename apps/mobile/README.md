# ReluvoAI Mobile

React-Native-Grundgerüst mit Expo für Android und iOS. Lokale Ansichten: Heute, Meine Zeiten und Profil. Die untere Navigation wechselt zwischen diesen Ansichten; Android-Zurück führt zunächst zu Heute zurück.

Keine Anmeldung, API-Verbindung, Datenspeicherung oder echte Zeitbuchung. Die Oberfläche bildet zunächst den Mitarbeiterbereich ab. Verwaltungsfunktionen für Inhaber und Admins folgen nach Anmeldung und Berechtigungen.

## Starten

Vom Repository-Hauptordner:

```powershell
pnpm dev:mobile
```

Expo startet auf Port 8081, zunächst nur lokal. Dies ist ein Metro-Entwicklungsserver, keine mobile Webanwendung und keine installierbare APK/IPA.

Für Expo Go auf einem echten Gerät im gleichen vertrauenswürdigen WLAN:

```powershell
pnpm dev:mobile:device
```

Den angezeigten QR-Code mit der zum SDK passenden Expo-Go-App öffnen. Windows-Firewall und lokales Netzwerk müssen die Verbindung erlauben. Kein Tunnel oder externer Build-Dienst ist eingerichtet.

## Prüfen

```powershell
pnpm typecheck:mobile
pnpm check:mobile
pnpm bundle:mobile
```

Die Paketprüfung vergleicht direkte Abhängigkeiten mit den Expo-SDK-Vorgaben. Der Bundle-Befehl erzeugt Android- und iOS-JavaScript-/Asset-Exporte unter apps/mobile/dist. Diese Prüfexporte deaktivieren Bytecode und sind keine Release-Artefakte. Das sind keine signierten nativen Builds und kein Nachweis eines Tests auf einem Gerät.

## Nachgewiesener Prüfstand

Am 03.11.2026 erfolgreich: TypeScript-Typprüfung, Expo-Paketkompatibilität sowie Android- und iOS-JavaScript-/Asset-Export einschließlich Original-Logo. Die React-Auflösung für Mobile, React Native und Expo wurde auf dieselbe Version geprüft.

Ein echter Geräte-/Simulator-Test sowie signierte APK-/IPA-Builds sind noch offen.

## Umgebung und Grenzen

- Expo SDK 58, React Native 0.88.1 und die von Expo vorgesehene React-Version 19.3.0.
- TypeScript 6.0.3 ist nur im Mobile-Paket fixiert; andere Pakete behalten ihre geprüften Versionen.
- React DOM ist ausschließlich als passende Expo-Abhängigkeit fixiert; die App konfiguriert keinen Web-Zielkanal.
- Die Webanwendungen haben eigene React-Paketkontexte. Es wird kein React-Komponentencode zwischen Web und Native geteilt.
- Metro verwendet die automatische Expo-Konfiguration für pnpm-Workspaces.
- Farben werden über @reluvoai/design-tokens/native eingebunden; das Original-Logo wird unverändert aus assets/branding geladen.
- Für native Android-Builds fehlen bislang nachgewiesene Android-Studio-/SDK-Werkzeuge.
- Native iOS-Builds benötigen macOS/Xcode oder einen gesondert freigegebenen Build-Dienst.
- App-Kennungen, Store-Icon, Signierung und Store-Veröffentlichung sind noch offen.
- Eine gezeigte persönliche Ansicht ist keine serverseitige Rechteprüfung.

Vor Datenbank- oder Tabellenänderungen gilt weiterhin docs/database-review.md.
