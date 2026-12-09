# ReluvoAI · Rollenwechsel für Personen

In **Personen** stehen Profilstatus und Firmenrolle nebeneinander. Der Profilstatus steuert den mobilen Personalzugang. Ein deaktiviertes oder archiviertes Profil mit eingerichtetem Zugang kann mit derselben Personal-ID reaktiviert werden. Die Person meldet sich anschließend erneut mit ihrem mobilen Passwort an.

## Vorgeschlagener Rollenwechsel

- **Mitarbeiter → Firmenadmin.** Der Firmeninhaber wählt ein aktives Mitarbeiterprofil, gibt die geschäftliche E-Mail-Adresse an und bestätigt mit seinem eigenen Passwort. ReluvoAI lädt die Person über einen einmaligen, 24 Stunden gültigen Link ein. Bei der Annahme bestätigt sie ihre E-Mail-Adresse und setzt ihr Webpasswort, falls sie noch keines hat. Erst dann wird die Firmenrolle aktiv. Personal-ID, mobile Zugangsdaten und Fachhistorie bleiben am selben Profil.
- **Firmenadmin → Mitarbeiter.** Der Firmeninhaber bestätigt die Änderung mit seinem Passwort. Der Webzugriff auf diese Firma endet sofort und delegierte Personalrechte werden entzogen. Mobiler Zugang und Fachhistorie bleiben erhalten. Zugänge zu anderen Firmen und Plattformrollen sind davon unabhängig.
- **Eigentümerschutz.** Die Rolle des verantwortlichen Firmeninhabers lässt sich über diesen Ablauf nicht entziehen. Nur der Firmeninhaber darf Rollen ändern. Die laufende Firmenrolle wird bei Webaktionen serverseitig geprüft.
- **Webzugang separat steuern.** Für weitere Firmenadmins kann der Firmeninhaber den Webzugang dieser Firma getrennt vom mobilen Profilstatus deaktivieren und gezielt wieder aktivieren. Die Oberfläche zeigt beide Zustände, damit der Umfang jeder Aktion eindeutig ist.

## Neue Tabelle `company_admin_invitations`

Eine Zeile pro Einladung für genau ein Personalprofil derselben Firma.

| Feld                        | Typ         | Regel                                                                      |
| --------------------------- | ----------- | -------------------------------------------------------------------------- |
| `id`                        | UUID        | Primärschlüssel.                                                           |
| `company_id`, `employee_id` | UUID        | Pflicht. Zusammengesetzter Verweis auf das Personalprofil derselben Firma. |
| `invited_by_user_id`        | UUID        | Pflicht. Der bestätigte Firmeninhaber als Absender.                        |
| `email`                     | Text        | Pflicht. Normalisierte Zieladresse, maximal 254 Zeichen.                   |
| `token_hash`                | Text        | Pflicht. Eindeutiger Hash des zufälligen Einladungslinks.                  |
| `created_at`, `expires_at`  | Zeitstempel | Pflicht. Ablauf nach 24 Stunden.                                           |
| `accepted_at`, `revoked_at` | Zeitstempel | Optional und gegenseitig ausgeschlossen.                                   |

Ein Index nach Firma und Mitarbeiter unterstützt offene Einladungen. Je Profil gibt es höchstens eine offene Einladung. Eine neue Einladung widerruft die vorherige. Annahme, Rollenwechsel und Protokolleintrag erfolgen gemeinsam in einer Transaktion. Der Server prüft bei Annahme erneut die Firma, das aktive Profil, die berechtigte Einladung und die E-Mail-Zuordnung. Eine schon einem anderen Konto zugeordnete Adresse erfordert eine gesonderte Klärung. Abgelaufene und widerrufene Links sind ungültig.

## Bestehende Tabellen

- `users` erhält bei erstmaliger Annahme die bestätigte Web-E-Mail, den Hash des selbst gewählten Webpassworts und das Bestätigungsdatum. Das bestehende mobile Passwort in `employee_credentials` bleibt erhalten.
- `company_memberships` speichert weiterhin `ADMIN` oder `EMPLOYEE` und den Zugangsstatus nur für die betroffene Firma. Die Datenbankberechtigung zum Ändern dieser Rolle wird auf den bestätigten Firmeninhaber und die Annahme einer gültigen Einladung begrenzt.
- `company_staff_permissions` verliert delegierte Personalrechte bei einer Rückstufung. `employee_audit_events` protokolliert Rollen- und Zugangsänderungen mit Zeitpunkt und Akteur.
- Bei endgültiger Personen- oder Firmenlöschung werden zugehörige Einladungen in der Löschvorschau gezählt und mit dem gelöschten Datensatz entfernt. Die bisherigen Schutzregeln für Arbeitszeiten, Dokumente und Arbeitspläne gelten weiter.

Die produktive Zustellung der Einladung setzt einen eingerichteten E-Mail-Versand voraus. Für die lokale Prüfung kann der Link in der Entwicklungsumgebung wie bei bestehenden Einladungsabläufen einmalig ausgegeben werden.
