# ReluvoAI · Firmen- und modulübergreifende Nummern

Vor der Umstellung vergaben Personal und Projekte ihre sichtbaren Nummern je Firma. Deshalb konnte dieselbe Personalnummer in mehreren Firmen vorkommen. Die technischen Datensatzschlüssel und die Firmenzuordnung halten die Profile auseinander. Rechnungen sind bisher ein vorbereiteter Bereich.

## Vergabe ab 1000000

Ein gemeinsamer Nummernvorrat vergibt in ReluvoAI jede sichtbare interne Nummer höchstens einmal. Personal, Projekte, Dokumentensendungen, Arbeitszeitbuchungen und Wochenplanversionen nutzen dieselbe Vergabe. Der Firmencode und die angemeldete Rolle bestimmen weiterhin, wer einen Datensatz öffnen darf.

Bei der Registrierung reserviert ReluvoAI einen fortlaufenden **Personalblock** anhand der angegebenen Teamgröße. Als Regel ist das Doppelte der oberen Grenze vorgesehen. Für die offene Kategorie **251+** ist das Doppelte der Untergrenze der Startwert.

| Teamgröße   | Reservierte Personalnummern |
| ----------- | --------------------------: |
| 1           |                           2 |
| 2–10        |                          20 |
| 11–50       |                         100 |
| 51–250      |                         500 |
| 251+        |                         502 |
| Ohne Angabe |                           2 |

Beispiel: Firma A wählt **2–10** und erhält **1000000 bis 1000019**, einschließlich beider Grenzen. Die nächste Firma beginnt bei **1000020**, sofern bis dahin keine anderen Nummern aus dem Vorrat vergeben wurden. Ist der Block von A später voll und reicht der gesamte vergebene oder reservierte Bereich dann bis **1000125**, erhält der nächste Mitarbeiter von A **1000126**. Ein reservierter Platz bleibt der Firma vorbehalten. Für Projekte und weitere Module werden einzelne Nummern aus dem gemeinsamen Vorrat vergeben.

Die interne ReluvoAI-ID einer späteren Rechnung und die Rechnungsnummer auf dem Beleg sind getrennte Angaben. Der jeweilige Rechnungsaussteller führt dafür seine Rechnungsnummernreihe. [§ 14 Abs. 4 Nr. 4 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html)

## Neue Tabellen

| Tabelle                     | Felder                                                                                                                                                                                       | Funktion und Regeln                                                                                                                                                                                                                                                                                                                           |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `global_number_cursor`      | `id` als feste Kennung 1, `next_number` als große Ganzzahl ab 1000000, `updated_at`                                                                                                          | Genau eine Zeile. Der Server sperrt sie bei Reservierung oder direkter Vergabe innerhalb der Transaktion. Der Zähler steigt und überspringt den gesamten bereits reservierten Bereich.                                                                                                                                                        |
| `company_number_blocks`     | `id` UUID, `company_id` UUID, `start_number`, `end_number`, `next_number` als große Ganzzahlen, `reserved_at` Zeitstempel                                                                    | Ein anfänglicher Personalblock pro Firma. Start und Ende sind inklusive. Ein Bereichsschutz verhindert Überschneidungen zwischen Firmen. `next_number` liegt im Block oder genau einen Schritt dahinter, wenn der Block voll ist.                                                                                                             |
| `global_number_assignments` | `public_number` große Ganzzahl als Primärschlüssel, `company_id` UUID, `record_type` Text, `record_id` UUID, optional `block_id` UUID, `issued_at` und optional `retired_at` als Zeitstempel | Der Primärschlüssel erzwingt Eindeutigkeit über alle Firmen und Module. `(record_type, record_id)` ist für zugeordnete Datensätze eindeutig. Ein verwendeter Block muss derselben Firma gehören und die Nummer enthalten. Bei einer endgültigen Löschung bleibt eine stillgelegte Nummer ohne Firmen-, Datensatz- oder Blockverweis erhalten. |

Nummern werden zusammen mit dem Datensatz gespeichert. Ein fehlgeschlagener Vorgang wird vollständig zurückgerollt. Ein wiederholter Anlageversuch mit demselben Anlageschlüssel erhält dieselbe Nummer. Archivierung behält die Nummer. Reservierte, bereits vergebene oder stillgelegte Nummern werden bei späteren Firmenlöschungen nicht erneut vergeben.

Zähler und Blöcke werden ausschließlich vom Backend über die abgesicherte Vergabe gelesen oder geändert. Die Apps erhalten nur Nummern für Datensätze, auf die ihr Konto bereits Zugriff hat. Zahlen werden über die API als Ziffernfolge übertragen, damit auch sehr große Nummern exakt bleiben.

## Bestandsdaten und betroffene Stellen

- **Firmen.** Die vorhandene Teamgröße bestimmt bei der Umstellung den anfänglichen Personalblock. Bestehende Firmen werden in der Reihenfolge ihrer Registrierung verarbeitet. Auch bestehende Mitarbeiter werden dem Block ihrer Firma zugeordnet. Reicht er bereits bei der Umstellung nicht aus, erhalten weitere Profile die nächste freie globale Nummer.
- **Personal.** Bestehende Profile erhalten eine globale Anzeige-ID. Die bisherige sechsstellige Nummer bleibt zusammen mit dem Firmencode als Login-Alias gültig, damit Mitarbeiter ihre Zugangsdaten weiterhin verwenden können. Neue Profile erhalten direkt die globale Nummer. Die alte Nummer wird bei neuen Profilen optional, und der alte Firmenzähler endet.
- **Projekte.** Bestehende Projekte erhalten eine globale ID mit der Anzeige `PRJ-` plus Nummer. Die bisherige Projektnummer bleibt als Altwert zur Suche erhalten. Neue Projekte verwenden ausschließlich die gemeinsame Vergabe.
- **Dokumente, Zeiten und Arbeitspläne.** Dokumentensendungen, Arbeitszeitbuchungen und Wochenplanversionen erhalten ihre Datensatznummer aus demselben Vorrat. Die bisher sichtbare Sendungs-ID wechselt zur globalen Nummer. Im Arbeitsplan bleiben Kalenderwoche und Jahr die Gruppierung für die Wochenansicht.
- **Verknüpfungen.** Die internen UUIDs bleiben die Schlüssel für Projektzuordnungen, Arbeitspläne, Zeiten, Dokumente und historische Einträge. Anzeigen, Suchfilter, Sortierung, Archiv und mobile Anmeldung werden auf die neue Nummer umgestellt. Projekt- und Personalnummern aus älteren Daten bleiben bei Bedarf gezielt suchbar.
- **Weitere Module.** Neue interne IDs werden über denselben Nummernvorrat vergeben, wenn das jeweilige Modul umgesetzt wird.

## Umstellung und Prüfung

1. Vergabetabellen und die Schutzregeln anlegen. Gleichzeitige Registrierungen, Blockgrenzen und wiederholte Anlagevorgänge testen.
2. Bestehende Firmen, Mitarbeiter und Projekte in der Testdatenbank umstellen. Prüfen, dass alte Anmeldungen, Dokumente, Zeiten und Arbeitspläne weiterhin zum richtigen Profil führen.
3. Neue IDs in Firmen-Web, Plattform und Mobile-App anzeigen. Die lokale Datenbank erst nach bestandenen Umstellungstests migrieren.
