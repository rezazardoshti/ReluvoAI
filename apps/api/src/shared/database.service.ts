import {
  ConflictException,
  Injectable,
  OnApplicationShutdown,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool, type PoolClient } from 'pg';

@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  readonly pool: Pool | undefined;
  constructor(config: ConfigService) {
    const connectionString = config.get<string>('DATABASE_URL');
    if (connectionString)
      this.pool = new Pool({
        connectionString,
        max: 8,
        connectionTimeoutMillis: 15000,
        idleTimeoutMillis: 10000,
      });
    this.pool?.on('error', () => console.error('PostgreSQL-Verbindung unterbrochen.'));
  }
  async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    if (!this.pool)
      throw new ServiceUnavailableException('Die Datenbank ist noch nicht eingerichtet.');
    let client: PoolClient;
    try {
      client = await this.pool.connect();
    } catch {
      throw new ServiceUnavailableException('Die Datenbank ist nicht erreichbar.');
    }
    try {
      await client.query('BEGIN');
      // Serialisiert Sicherheitsänderungen einschließlich Prüfung des letzten Superadmins.
      await client.query('SELECT pg_advisory_xact_lock(72491821)');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      const constraint = (error as { constraint?: string }).constraint;
      const messages: Record<string, string> = {
        absence_calendars_company_id_year_name_key:
          'Ein Kalender mit diesem Namen existiert für dieses Jahr bereits. Bitte den vorhandenen Kalender auswählen.',
        absence_other_reason: 'Bitte den Grund der Abwesenheit angeben.',
        absence_rejection_reason: 'Bitte die Ablehnung begründen.',
        employees_company_email:
          'Diese E-Mail wird in dieser Firma bereits verwendet. Bitte das vorhandene Personalprofil verwenden.',
        employees_company_person:
          'Diese Person besitzt in dieser Firma bereits ein Personalprofil.',
        person_email_mismatch:
          'Diese E-Mail kann dieser Person nicht zugeordnet werden. Bitte die Angaben prüfen.',
        person_data_mismatch:
          'Die Personendaten passen nicht zur E-Mail-Zuordnung. Bitte Vorname, Nachname und Geburtsdatum prüfen. Bei einer Namensänderung ist eine Prüfung durch den Superadmin erforderlich.',
        person_birth_required:
          'Für die Zuordnung zu einer weiteren Firma muss das Geburtsdatum vollständig hinterlegt und geprüft sein.',
        person_confirmation_required:
          'Bitte die E-Mail-Zuordnung mit einem neuen Bestätigungscode bestätigen.',
        person_email_required:
          'Bitte eine neue E-Mail-Adresse angeben und bestätigen. Die bestätigte Adresse darf nicht ersatzlos entfernt werden.',
      };
      if (constraint && messages[constraint]) throw new ConflictException(messages[constraint]);
      throw error;
    } finally {
      client.release();
    }
  }
  async onApplicationShutdown() {
    await this.pool?.end();
  }
}
