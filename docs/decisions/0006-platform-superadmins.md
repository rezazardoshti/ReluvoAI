# 0006: SaaS-Plattform und Superadmin-Zugang

Status: Funktionsumfang und die fünf Tabellen users, platform_admins, platform_sessions, platform_admin_invitations und platform_audit_events ausdrücklich durch den Product Owner freigegeben.

Die Plattformverwaltung erhält Vorrang vor Firmenregistrierung und Fachmodulen. Der erste Zugang wird einmalig lokal eingerichtet; weitere Superadmins entstehen über von bestehenden Superadmins vergebene Aktivierungslinks. Sperren und Rechteentzug berücksichtigen alle Sitzungen. Mindestens ein aktiver Superadmin bleibt erhalten.

PostgreSQL wird mit dem pg-Treiber und versioniertem SQL verwendet. Für diese Phase ist kein ORM erforderlich. Transaktionssperren serialisieren sicherheitsrelevante Änderungen. Der HTTP-Controller und die Plattform-Anwendungsfälle liegen im Plattformmodul; die Verbindungsverwaltung liegt im DatabaseService. Die späteren Firmen- und Fachmodule bleiben gesondert.

Serverseitige, widerrufbare Sitzungen verwenden HttpOnly-Cookies und eine exakte Origin-Prüfung. Kein Browser erhält Datenbankzugriff. Passwörter und Aktivierungstoken werden ausschließlich gehasht gespeichert. Geheimnisse und lokale Daten bleiben außerhalb von Git.

Einrichtung, Rechte, Datenmodell und offene Produktivschritte: [Superadmin-Dokumentation](../superadmin.md).
