import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { readFile, statfs } from 'node:fs/promises';
import { cpus, freemem, loadavg, totalmem, uptime } from 'node:os';

const intervalMs = 5_000;
const historySize = 60;
type Capacity = { used: number; total: number };

function cpuCounters() {
  const values = { idle: 0, total: 0 };
  for (const { times } of cpus()) {
    values.idle += times.idle;
    values.total += times.idle + times.user + times.nice + times.sys + times.irq;
  }
  return values;
}

async function memory() {
  try {
    const raw = await readFile('/proc/meminfo', 'utf8');
    const values = new Map(
      [...raw.matchAll(/^(\w+):\s+(\d+) kB$/gm)].map(([, key, amount]) => [
        key,
        Number(amount) * 1024,
      ]),
    );
    const total = values.get('MemTotal') ?? totalmem();
    const available = values.get('MemAvailable') ?? freemem();
    const swap = values.get('SwapTotal') ?? 0;
    return {
      ram: { used: Math.max(0, total - available), total },
      swap: { used: Math.max(0, swap - (values.get('SwapFree') ?? swap)), total: swap },
    };
  } catch {
    return { ram: { used: totalmem() - freemem(), total: totalmem() }, swap: null };
  }
}

async function disk(path: string): Promise<Capacity | null> {
  try {
    const info = await statfs(path);
    return { used: (info.blocks - info.bavail) * info.bsize, total: info.blocks * info.bsize };
  } catch {
    return null;
  }
}

@Injectable()
export class ServerMonitor implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private previous = cpuCounters();
  private sampling = false;
  private history: { at: number; cpu: number; ram: number }[] = [];
  private latest: Awaited<ReturnType<ServerMonitor['sample']>> | null = null;

  onModuleInit() {
    this.collect();
    this.timer = setInterval(() => this.collect(), intervalMs);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async sample() {
    const counters = cpuCounters();
    const total = counters.total - this.previous.total;
    const idle = counters.idle - this.previous.idle;
    this.previous = counters;
    const cpu =
      total > 0 && idle >= 0 ? Math.max(0, Math.min(100, (1 - idle / total) * 100)) : null;
    const [mem, storage] = await Promise.all([
      memory(),
      disk(process.platform === 'win32' ? process.cwd() : '/'),
    ]);
    return {
      at: Date.now(),
      cpu,
      cores: cpus().length,
      load: loadavg()[0] ?? 0,
      uptime: uptime(),
      ...mem,
      disk: storage,
    };
  }

  private collect() {
    if (this.sampling) return;
    this.sampling = true;
    void this.sample()
      .then((sample) => {
        this.latest = sample;
        if (sample.cpu !== null) {
          this.history.push({
            at: sample.at,
            cpu: sample.cpu,
            ram: (sample.ram.used / sample.ram.total) * 100,
          });
          if (this.history.length > historySize) this.history.shift();
        }
      })
      .finally(() => {
        this.sampling = false;
      })
      .catch(() => {
        /* Keep the last reading and let the dashboard mark it stale. */
      });
  }

  snapshot() {
    return { latest: this.latest, history: this.history };
  }
}
