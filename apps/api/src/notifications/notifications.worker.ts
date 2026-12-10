import { Injectable, Logger, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common';
import { DatabaseService } from '../shared/database.service.js';
type Job = { id: string; lease: string; notification: string; token: string; sound: boolean };
@Injectable()
export class NotificationsWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running = false;
  private cleaned = 0;
  private readonly logger = new Logger('Mitteilungen');
  constructor(private readonly db: DatabaseService) {}
  onModuleInit() {
    this.timer = setInterval(() => void this.tick(), 15000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  private async tick() {
    if (this.running || !this.db.pool) return;
    this.running = true;
    try {
      if (Date.now() - this.cleaned > 3600000) {
        await this.db.transaction((c) => c.query('SELECT notification_cleanup()'));
        this.cleaned = Date.now();
      }
      if (process.env.NOTIFICATION_PUSH_ENABLED !== 'true') return;
      const jobs = await this.db.transaction(
        async (c) => (await c.query<Job>('SELECT * FROM notification_push_claim()')).rows,
      );
      if (jobs.length) {
        try {
          const response = await fetch('https://exp.host/--/api/v2/push/send', {
            method: 'POST',
            headers: this.headers(),
            signal: AbortSignal.timeout(20000),
            body: JSON.stringify(
              jobs.map((j) => ({
                to: j.token,
                title: 'ReluvoAI',
                body: 'Es gibt eine neue Mitteilung in Ihrer App.',
                data: { notificationId: j.notification },
                ...(j.sound ? { sound: 'default' } : {}),
                channelId: j.sound ? 'updates' : 'updates-quiet',
                ttl: 86400,
              })),
            ),
          });
          const body = (await response.json()) as {
            data?: { status?: string; id?: string; details?: { error?: string } }[];
          };
          if (!response.ok || !Array.isArray(body.data) || body.data.length !== jobs.length)
            throw Error('Push response');
          for (let i = 0; i < jobs.length; i++) {
            const j = jobs[i]!;
            const t = body.data[i]!;
            await this.result(
              j,
              t.status === 'ok' && t.id ? 'accepted' : 'retry',
              t.id ?? null,
              t.details?.error ?? null,
            );
          }
        } catch {
          for (const j of jobs) await this.result(j, 'retry', null, 'TransportUnavailable');
        }
      }
      const receipts = await this.db.transaction(
        async (c) =>
          (
            await c.query<{ id: string; ticket: string }>(
              'SELECT * FROM notification_push_receipts()',
            )
          ).rows,
      );
      if (receipts.length) {
        const response = await fetch('https://exp.host/--/api/v2/push/getReceipts', {
          method: 'POST',
          headers: this.headers(),
          signal: AbortSignal.timeout(20000),
          body: JSON.stringify({ ids: receipts.map((r) => r.ticket) }),
        });
        if (response.ok) {
          const b = (await response.json()) as {
            data?: Record<string, { status?: string; details?: { error?: string } }>;
          };
          for (const r of receipts) {
            const v = b.data?.[r.ticket];
            if (v)
              await this.db.transaction((c) =>
                c.query('SELECT notification_push_result($1,NULL,$2,NULL,$3)', [
                  r.id,
                  v.status === 'ok' ? 'receipt_ok' : 'retry',
                  v.details?.error ?? null,
                ]),
              );
          }
        }
      }
    } catch {
      this.logger.warn('Mitteilungszustellung wird später erneut geprüft.');
    } finally {
      this.running = false;
    }
  }
  private headers() {
    return {
      'Content-Type': 'application/json',
      ...(process.env.EXPO_PUSH_ACCESS_TOKEN
        ? { Authorization: 'Bearer ' + process.env.EXPO_PUSH_ACCESS_TOKEN }
        : {}),
    };
  }
  private result(j: Job, state: string, ticket: string | null, error: string | null) {
    return this.db.transaction((c) =>
      c.query('SELECT notification_push_result($1,$2,$3,$4,$5)', [
        j.id,
        j.lease,
        state,
        ticket,
        error,
      ]),
    );
  }
}
