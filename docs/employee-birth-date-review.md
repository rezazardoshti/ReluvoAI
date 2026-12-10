# Geburtsdatum – freigegeben am 13.11.2026

Der Product Owner hat die Erweiterung nach Vorstellung ausdrücklich freigegeben.

`employees.date_of_birth`: optionales Datum ohne Uhrzeit, Standard NULL. Keine zukünftigen oder unendlichen Datumswerte. Bestehende Zeilen bleiben unverändert. Keine neuen Schlüssel, Indizes oder Beziehungen erforderlich; bestehende Firmenzuordnung, Archivierung und Löschregeln bleiben erhalten. Firmenadmins mit Personalrecht und berechtigte Superadmins bearbeiten das Datum über die vorhandene versionierte Profiländerung mit Audit-Ereignis. Mobile Mitarbeiter lesen ausschließlich das eigene Datum; die Kontaktänderungs-API erlaubt keine Änderung des Geburtsdatums. Vor der lokalen Migration wird eine Datenbanksicherung erstellt.
