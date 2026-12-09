# ReluvoAI Plattform-Web

React-/TypeScript-Oberfläche für Superadmins mit Anmeldung, verpflichtendem Startpasswortwechsel, Dashboard, Superadminverwaltung, Einladungen, Aktivitätsprotokoll und eigener Passwortänderung. Logo sowie Violett/Weiß folgen dem vorhandenen Branding.

Lokal: pnpm dev:platform, http://127.0.0.1:5173. Backend und PostgreSQL müssen gestartet sein. Der Vite-Proxy verbindet /v1/platform mit http://127.0.0.1:3000; PLATFORM_API_TARGET kann ausschließlich für den lokalen Start abweichend gesetzt werden.

[Einrichtung und Grenzen](../../docs/superadmin.md). Firmenregistrierung und Modulfreischaltungen sind noch nicht umgesetzt.
