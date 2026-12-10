# Teamplan und Sichtbarkeit · Freigabe 22.11.2026

Freigegeben im Chat: vollständiger Teamplan in der Mobile-App und ein Kästchen in Admin und Superadmin. Ohne Häkchen ist der veröffentlichte Firmenplan sichtbar; mit Häkchen sehen Mitarbeiter nur ihren eigenen Plan.

## Firmeneinstellung

`companies.team_schedule_hidden`: verpflichtender Ja/Nein-Wert, Vorgabe `false`, auch für bestehende Firmen. Keine neuen Schlüssel, Beziehungen oder Indizes; Firmenzuordnung, Archivierung und Löschregeln bleiben unverändert. Die Wochenplanung bleibt in den bestehenden Planungstabellen.

Firmenadmins ihrer Firma und aktive Superadmins dürfen die Einstellung speichern. Der bisherige Änderungszeitpunkt der Firma schützt vor gleichzeitigem Überschreiben. Ein geschützter Speichervorgang ändert ausschließlich dieses Feld und den Änderungszeitpunkt; der Vorgang wird in den vorhandenen Aktivitäten (`employee_audit_events`, Mitarbeiterbezug leer) protokolliert. Zusätzliche Zugriffspolicies gelten ausschließlich für den Eigentümer der geschützten Funktionen innerhalb ihres firmenspezifischen Ausführungskontexts, nicht für die normale Anwendungsrolle.

## Geschützte Teamansicht

Ein eigener Lesevorgang prüft die aktive angemeldete Mitarbeitersitzung, den aktuellen Zugang und die aktive Firma. Die Firma wird aus der Sitzung bestimmt und kann nicht vom Client gewählt werden. Ist der Teamplan ausgeblendet, werden keine Teamdaten geliefert. Andernfalls enthält die Antwort ausschließlich die angefragte veröffentlichte Woche einschließlich übergreifender Nachtschichten, Namen sowie Projekt/Einsatzort und Start/Ende. Personalnummern, E-Mail, Geburtsdatum, persönliche Hinweise, Abwesenheitsgründe und andere Profildaten sind ausgeschlossen. Entwürfe bleiben gesperrt. Die normale mobile Einzelansicht und deren Zugriffspolicies bleiben unverändert.

Die Mobile-App zeigt die eigene Zeile hervorgehoben, feste Namen, seitlich verschiebbare Tage, eine Mitarbeitersuche und bei großen Teams mehrere Seiten. Auf der Teamansicht werden neue Daten regelmäßig geladen; eine zwischenzeitliche Sperrung entfernt die angezeigten Teamdaten bei der nächsten Prüfung.

Vor Anwendung wird die bestehende lokale Datenbank gesichert. Geprüft werden Firmenisolation, private Felder, Entwürfe, Sperren/Freigeben, beide Verwaltungsrollen, gleichzeitige Änderungen, Nachtschichten sowie iPhone- und Android-Bundles.

Die Teamansicht verwendet bei veröffentlichten Wochen die damals gespeicherte Firmenzeitzone. Die Zeitzonenpräzisierung wird als 0022 angewendet; die bereits angewendete Migration 0021 bleibt unverändert.
