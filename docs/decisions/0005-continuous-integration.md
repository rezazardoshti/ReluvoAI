# 0005: GitHub-Prüfungen

Datum: 03.11.2026
Status: Vorbereitung der automatischen Prüfungen im Chat freigegeben.

## Entscheidung

Ein Workflow prüft Pushes nach main und Pull Requests nach main. Allgemeine Format-, Typ- und Expo-Prüfungen bilden die Voraussetzung für Web/API und getrennte Android-/iOS-JavaScript-Exporte.

GitHub verwendet Ubuntu 24.04, Node 24.22.2 und die bereits fixierte pnpm-Version. Actions werden auf vollständige Commit-SHAs festgelegt. Abhängigkeiten werden mit unveränderter Lockdatei und ohne Installationsskripte aufgebaut.

Die Expo-Paketprüfung nutzt die offiziellen SDK-Empfehlungen mit Netzwerkzugriff; die anschließenden Mobile-Exporte laufen offline mit den installierten Paketen. Die Pipeline baut und testet ausschließlich das bestehende Grundgerüst und benötigt keine Datenbank.

## Werkzeug-Kompatibilität

Die vollständige Typprüfung hat unvollständige veröffentlichte Abhängigkeiten von babel-plugin-react-compiler 1.0.0 sichtbar gemacht. Dessen Deklaration importiert Babel-Typen und Zod 4, die bei der Installation nicht vollständig als Paketabhängigkeiten hinterlegt sind. Eine versionsgenaue pnpm-Paketerweiterung ergänzt @types/babel__core 7.20.5, @types/babel__traverse 7.28.0 und zod 4.6.7. Die Lockdatei hält diese Auflösung fest. Die strenge Typprüfung bleibt bestehen; es werden keine Fachfunktionen oder Datenmodelle ergänzt.

## Grenzen

Der Workflow wird erst durch einen Commit und Push auf GitHub verfügbar. Lokale Validierung ist kein Nachweis eines erfolgreichen GitHub-Laufs. Keine Branch-Schutzregeln, Releases oder Deployments sind Bestandteil dieser Freigabe.

## Grundlagen

- [Checkout](https://github.com/actions/checkout)
- [Node.js einrichten](https://github.com/actions/setup-node)
- [pnpm einrichten](https://github.com/pnpm/action-setup)
- [Node.js-Veröffentlichungen](https://nodejs.org/dist/index.json)
