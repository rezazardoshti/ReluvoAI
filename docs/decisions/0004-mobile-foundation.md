# 0004: Expo-Mobile-Grundgerüst

Datum: 03.11.2026
Status: Grundgerüst mit Expo im Chat freigegeben.

## Entscheidung

- Expo SDK 58.0.23 mit React Native 0.88.1 und der von Expo vorgesehenen React-Version 19.3.0.
- Der Workspace erlaubt Node 22 ab 22.14.0 oder Node 24 ab 24.3.0; dies präzisiert die Node-24-Untergrenze aus Entscheidung 0001.
- TypeScript 6.0.3 im Mobile-Paket entspricht der Expo-SDK-Empfehlung; Web, API und gemeinsame Konfiguration behalten TypeScript 5.9.3.
- Safe-Area-Unterstützung 5.11.1 für Geräte mit Aussparungen und Systemnavigation.
- Native Ansichten Heute, Meine Zeiten und Profil; Wechsel über eine untere Navigation. Android-Zurück führt aus Unteransichten zu Heute zurück.
- Keine zusätzliche Routing-Bibliothek für diese drei lokalen Grundansichten. Navigation wird vor echten Anmelde- oder Fachabläufen neu bewertet.
- Metro verwendet die offizielle automatische Workspace-Konfiguration.
- Native Palette unter @reluvoai/design-tokens/native und unverändertes Original-Logo.
- Expo Go ist der vorgesehene erste Geräte-Prüfweg. Native Builds und Store-Verteilung folgen separat.

## Grenzen

Kein produktiver Zugang, keine API-Verbindung, keine Datenbank und keine echte Zeitbuchung. Kein Mobile-Web-Client. Die Webanwendungen behalten ihre eigenen React-Paketkontexte; es werden keine React-Komponenten zwischen Web und Native geteilt.

Die Bundle-Prüfung exportiert nur plattformbezogenes JavaScript und Assets, keine APK oder IPA. Sie ersetzt keinen Gerätetest. App-Kennungen, Store-Icons, Signierung und Hosting-/Build-Dienste sind noch nicht festgelegt.

## Quellen

- [Expo SDK](https://docs.expo.dev/versions/latest/)
- [Expo-Monorepositories](https://docs.expo.dev/guides/monorepos/)
- Paketversionen anhand des Kompatibilitätsmanifests von expo@58.0.23 geprüft.
