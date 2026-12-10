# ReluvoAI Mobile

Mitarbeiter-App für iPhone und Android mit Expo / React Native. Das Original-Logo und die violett-weiße Gestaltung bleiben erhalten.

## Bereiche

- Heute: Zeiterfassung und Schnellzugriff auf die Arbeitsbereiche.
- Zeiterfassung: Start/Ende, Projekte, Pausen nach Firmeneinstellung, Monatsübersicht, Nachträge und begründete Korrekturen.
- Arbeitsplan: Eigene Einsätze und, wenn durch die Firma freigegeben, der veröffentlichte Teamplan.
- Postfach: Nachrichten, optionale Betreffzeile, Dateien und Galerie, Anhänge und persönlicher Papierkorb.
- Abwesenheiten: Urlaub, Krankmeldung und sonstige Abwesenheiten; Jahreswerte und Resturlaub.
- Mein Konto: Profil, Mitarbeiterfoto, Passwort und eigene Sitzungen.

Das Menü liegt links, das Logo rechts. Abmelden ist im Seitenmenü. Eine Abmeldung widerruft die aktuelle Sitzung über die bestehende API und entfernt den lokalen Zugang; auch der bisherige Offline-Fall bleibt erhalten. Das Menü lässt sich über Schließen, den Hintergrund und Android-Zurück schließen. Lange Listen sind scrollbar.

## Lokal starten

Vom Repository-Hauptordner auf E::

    pnpm dev:mobile:device

Der Entwicklungsserver verwendet Port 8081. Expo Go und Entwicklungsrechner müssen über dasselbe lokale Netzwerk erreichbar sein. Die API-Adresse steht lokal in apps/mobile/.env; diese Datei enthält keine Produktionsfreigabe.

Die Browseroberflächen laufen getrennt:

    pnpm dev:platform
    pnpm dev:company

## Prüfen

    pnpm typecheck:mobile
    pnpm check:mobile
    pnpm bundle:mobile

Der letzte Befehl exportiert die JavaScript- und Asset-Pakete für Android und iOS. Solche Exporte sind keine signierten APK-/AAB-/IPA-Dateien und ersetzen keinen echten Gerätetest.

## Verbindung und Berechtigungen

Die App verwendet ihre bestehende Mitarbeiter-API und SecureStore. Produktive API-Verbindungen müssen HTTPS verwenden; HTTP bleibt auf Entwicklung beschränkt. Standortpunkte werden nur bei den vorgesehenen Buchungen und gemäß Firmeneinstellung erfasst, ohne Hintergrundortung. Dateien und Galerie verwenden weiterhin die vorhandenen Systemauswahlen.

## Store-Vorbereitung

Beide Zielplattformen sind in app.json konfiguriert. Für die Veröffentlichung fehlen noch verbindliche App-Kennungen, Entwicklerkonten und Signierung, Produktions-API, Store-Grafiken, Datenschutz-/Supportangaben sowie native Gerätetests. Es wurde keine Veröffentlichung ausgelöst.

Der konkrete Prüfstand und die offenen Schritte stehen in docs/mobile-release-review.md im Repository-Hauptordner.

## Mitteilungen

Es gibt ausdrücklich keine mobile Glocke. Neue Hinweise erscheinen in der geöffneten App; persönliche Kategorien lassen sich unter Mein Konto / Mitteilungseinstellungen ändern. Die Mitteilungs-API prüft bei jedem Öffnen erneut Firma, Sitzung und Zielberechtigung.

Echte Push-Mitteilungen außerhalb der App benötigen einen eigenen nativen Build und eingerichtete Expo-/FCM-/APNs-Zugänge. In Expo Go ist der Push-Schalter entsprechend gesperrt. Die installierten Bibliotheken und die Konfiguration bereiten diese Funktion vor; der Server sendet ohne bewusste Konfiguration keine externen Push-Mitteilungen. Die konkreten Voraussetzungen stehen in docs/notifications-review.md.
