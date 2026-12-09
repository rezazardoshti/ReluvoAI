# Technische Korrektur der freigegebenen Zahlungsprüfung

Status: ausdrücklich mit „Ja, Korrektur 0034 anwenden“ freigegeben.
Bei der Summe bereits zugeordneter Zahlungen heißen zwei verknüpfte Spalten amount. Die bestehende SQL-Prüfung muss ausdrücklich die Spalte der Zahlungszuordnung verwenden.
Geplante Migration 0034 ersetzt ausschließlich SELECT coalesce(sum(amount),0) INTO used_document durch SELECT coalesce(sum(a.amount),0) INTO used_document in finance_allocation_guard().
Keine neuen Tabellen, Felder, Geschäftsregeln oder Zugriffsrechte. Der bereits freigegebene Schutz vor Überzahlung bleibt unverändert und wird dadurch ausführbar.
Vor Anwendung erneut sichern. Ursprüngliche Migrationen bleiben unverändert; Änderung mit eigener Fingerabdruckprüfung. Tests: Teilzahlung, vollständige Zahlung, abgewiesene Überzahlung, nachvollziehbares Storno und ROLLBACK.
