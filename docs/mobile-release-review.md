# Mobile: Gestaltung und Store-Vorbereitung

Stand: 24.11.2026. Arbeitsverzeichnis: E:/SaaS/ReluvoAI/ReluvoAI-Grundgeruest.

## Umgesetzt

- Gemeinsame Oberflächen, Abstände und Buttons in allen mobilen Hauptbereichen.
- Menü links und unverändertes Original-Logo rechts.
- Scrollbares Seitenmenü mit Name/Firma, aktiver Ansicht und Abmelden.
- Startseite mit Zeiterfassung und klaren Schnellzugriffen.
- Native Menü-Symbole ohne neue Bibliothek; keine Emojis als Navigation.
- Bestehende APIs, Rechte, Zeitbuchungen, Ferien-/Krankheitsberechnung und Nachrichtenzustände bleiben erhalten.
- Profil bleibt eine lesbare Liste statt einer Ansammlung von Datenboxen.
- Keine Schema-, Datenbank- oder Rechteänderungen.

## Prüfung

Erfolgreich am 24.11.2026: TypeScript-Prüfung, Android-Prüfexport (699 Module) und iOS-Prüfexport (701 Module), jeweils mit Original-Logo. Ausgaben: apps/mobile/dist/android und apps/mobile/dist/ios. Es wurde in diesem Schritt kein realer iPhone-/Android-Gerätetest durchgeführt. Keine Store-Übermittlung oder Signierung wurde gestartet.

Für die Geräteprüfung: kleines Display und große Schrift, Menü öffnen/schließen und Android-Zurück, Anmeldung/Abmeldung, Tastatur und Dialoge, laufende Buchung, Projektwahl, Zeitkorrekturen, Teamplan, Nachrichten mit PDF/Bild sowie Urlaub/Krankmeldung prüfen. Nur eigens freigegebene Testkonten verwenden; keine produktiven Mitarbeiterdaten ändern.

## Vor einem Store-Release noch festzulegen

1. Verbindliche iOS-Bundle-ID und Android-Paketkennung unter dem tatsächlich kontrollierten Firmennamen/Domain; vorhandene Kennungen nicht ersetzen.
2. Apple-/Google-Entwicklerkonten, Expo-Projekt und Signierung. Keine Passwörter oder privaten Schlüssel einchecken.
3. Öffentliche Produktions-API über HTTPS. Eine lokale WLAN-Adresse funktioniert nicht als produktiver Store-Endpunkt.
4. App-Icon, Startbild und Store-Screenshots mit freigegebenen Original-Markenelementen.
5. Öffentliche Datenschutz- und Supportseiten sowie passende Angaben zu den tatsächlich übertragenen Profil-, Standort-, Zeit-, Nachrichten- und Krankheitsdaten.
6. Vertrieb als Mitarbeiter-App, Review-Zugang und gegebenenfalls Anforderungen an Kontolöschung anhand des tatsächlichen Kontomodells entscheiden; hier keine zusätzlichen Funktionen oder Datenbankänderungen ungeprüft ergänzen.
7. Signierte native Testversionen auf iPhone und Android prüfen, danach zuerst TestFlight beziehungsweise einen internen Google-Play-Test verwenden.

## Offizielle Quellen

- Expo: Projektkonfiguration und App-Kennungen: https://docs.expo.dev/build-reference/build-configuration/
- Expo: Store-Übermittlung: https://docs.expo.dev/deploy/submit-to-app-stores/
- Apple: App Review Guidelines: https://developer.apple.com/app-store/review/guidelines/
- Google: App für die Prüfung vorbereiten: https://support.google.com/googleplay/android-developer/answer/9859455

Die Store-Freigabe ist ein eigener Schritt. Ein JavaScript-Prüfexport ist keine veröffentlichbare native App und keine Zusage einer Store-Zulassung.
