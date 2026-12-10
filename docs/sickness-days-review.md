# Dauer von Krankmeldungen – Entwurf vom 23.11.2026

## Beauftragte Anzeige

Mitarbeiter sehen die Dauer ihrer eigenen Krankmeldung, Firmenadmins die ihrer Firma.
Gezählt werden Kalendertage einschließlich Start- und Enddatum, unabhängig von Urlaub und Firmenfeiertagen.
Bei offenem Ende wird bis zum heutigen Tag in der Zeitzone der Firma gezählt und „bisher“ angezeigt.
Ein offener Beginn in der Zukunft ergibt bisher null Tage. Das Urlaubskonto wird nicht verändert.
Es wird keine Diagnose und keine rechtliche Anspruchs- oder Entgeltberechnung abgeleitet.

## Gesondert freizugebende Datenbankänderung

Keine neuen Tabellen, Spalten, Indizes oder Geschäftsdaten.
Die vorhandene geschützte Funktion absence_support_events wird in einer neuen Migration um zwei ausdrücklich ausgewählte Rückgabewerte erweitert:

- sick_days: ganze Zahl der Kalendertage der zugehörigen aktuellen Krankmeldung, sonst leer;
- sick_days_ongoing: wahr bei einer Krankmeldung ohne Enddatum.

Die Tabellen absence_events und absence_requests werden nur für den bereits firmenbezogenen Support-Lesevorgang verknüpft.
Der Superadmin sieht ausschließlich diese Dauer zusätzlich zu seinen bisherigen Aktivitäten.
Keine Nachrichtentexte, Ablehnungsgründe, Diagnosen, Nachweise, Namen oder einzelnen Krankheitsdaten werden zusätzlich zurückgegeben.
Die aktive Superadmin-Sitzung wird weiter innerhalb der Funktion selbst geprüft. Die Firmenzuordnung bleibt strikt, der Lesekontext wird auch nach Fehlern wiederhergestellt.
Die Funktion bleibt nicht öffentlich ausführbar; neue Schreibrechte werden nicht vergeben.
Bestehende Ereignisse und Anträge werden nicht verändert. Zuordnung, Löschregeln und Berechtigungen anderer Rollen bleiben erhalten.

## Durchführung

Ausdrücklich am 23.11.2026 freigegeben: „Ja, Krankheitstage in allen drei Bereichen anzeigen“. Migration 0027 erweitert ausschließlich die beschriebene Lesefunktion. Vor Anwendung eine Datensicherung erstellen und ihre Lesbarkeit prüfen.
Prüfen: ein Tag, mehrere Tage, Wochenende, Jahreswechsel, offenes Ende, fremder Mitarbeiter/fremde Firma, ungültige Sitzung und unveränderte Schreibverbote.

## Ergänzung während des freigegebenen Auftrags

Der Product Owner präzisiert: Krankheit ist nur eine Meldung, ohne Genehmigung/Ablehnung; Wochenenden und Feiertage zählen; gewünscht ist auch die Summe aller Krankheitstage.
Die Jahresübersicht zeigt deshalb eine Summe der gemeldeten Kalendertage, keinen Anspruch und keinen Restwert für Krankheit.
Stornierte Meldungen zählen nicht. Überschneidungen zählen je Mitarbeiter und Kalendertag nur einmal. Offene Meldungen zählen bis heute in Firmenzeitzone.
Migration 0028 ergänzt im bereits geschützten Jahresübersicht-Lesevorgang nur diese numerische Summe und eine Kennzeichnung für offene Meldungen.
Es werden keine zusätzlichen einzelnen Krankheitsdaten oder Texte an den Superadmin übertragen. Die bestätigten Beschränkungen auf eigene Firma, gültige Plattform-Sitzung und reinen Lesezugriff bleiben unverändert.

## Abschluss und Prüfung

Die Lesefunktionen 0027 und 0028 sind nach geprüften Datensicherungen angewendet. Die wiederholte Ausführung des Migrationsablaufs bestätigt unveränderte Fingerprints.
Sicherungen: .local/reluvoai-before-0027-1795455869501.dump und .local/reluvoai-before-0028-1795456409377.dump; beide Inhaltsverzeichnisse wurden mit pg_restore geprüft.
Die Krankheitstage stehen am einzelnen Eintrag und als Summe je Mitarbeiter im ausgewählten Jahr. Vorhandene Urlaubsansprüche und Resturlaub bleiben davon getrennt.
Krankmeldungen sind unmittelbar gemeldet und zählen ohne Genehmigung. Die Statusfilter für Krankheit enthalten keine Genehmigung/Ablehnung; auf Mobile werden Status je Bereich unabhängig gefiltert.
Zwölf Rechenprüfungen sowie der umfassende Rollen-/Workflowtest sind erfolgreich, einschließlich gleicher Summen in allen drei Schichten, offener Meldungen, Überschneidungen, Feiertagen/Wochenenden, Jahreswechsel und Rücknahme.
Testdaten wurden vollständig zurückgenommen. Der Superadmin erhält ausschließlich die freigegebenen numerischen Werte, keine zusätzlichen Krankheitsinhalte.
