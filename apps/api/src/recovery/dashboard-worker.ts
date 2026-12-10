import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../shared/database.service.js';
import { RecoveryMail } from './recovery-mail.js';

@Injectable()
export class DashboardWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  constructor(
    private readonly db: DatabaseService,
    private readonly mail: RecoveryMail,
  ) {}
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  onApplicationBootstrap() {
    this.timer = setInterval(() => void this.tick(), 60000);
    this.timer.unref();
    void this.tick();
  }
  onApplicationShutdown() {
    clearInterval(this.timer);
  }
  private work<T>(fn: (c: PoolClient) => Promise<T>) {
    return this.db.transaction(async (c) => {
      await c.query("SELECT set_config('app.billing_worker','true',true)");
      return fn(c);
    });
  }
  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await this.work((c) => c.query('SELECT dashboard_run()'));
      this.mail.ensureConfigured();
      const batch = await this.work((c) =>
        c.query(
          'SELECT day::text,company_id,employee_id,recipient,first_name,firm FROM dashboard_claim()',
        ),
      );
      for (const row of batch.rows) {
        const sent = await this.mail.send(
          row.recipient,
          'Herzlichen Glückwunsch zum Geburtstag!',
          'Hallo ' +
            row.first_name +
            ',\n\nwir wünschen dir alles Gute zum Geburtstag und ein gesundes neues Lebensjahr!\n\nDein Team von ' +
            row.firm,
          undefined,
          undefined,
          row.firm,
        );
        await this.work((c) =>
          c.query(
            'UPDATE dashboard_greetings SET state=$4 WHERE day=$1 AND company_id=$2 AND employee_id=$3',
            [row.day, row.company_id, row.employee_id, sent ? 'sent' : 'failed'],
          ),
        );
      }
    } catch {
      Logger.warn(
        'Dashboard-Tageslauf oder Geburtstagsversand konnte nicht abgeschlossen werden.',
        'DashboardWorker',
      );
    } finally {
      this.running = false;
    }
  }
}
