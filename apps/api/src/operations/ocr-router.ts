import {
  Logger,
  ServiceUnavailableException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import sharp from 'sharp';
import {
  OcrFailure,
  ocrEngines,
  prepareOcrImage,
  type OcrEngine,
  type OcrProblem,
  type OcrReader,
} from './ocr-engines.js';

const probeInterval = 15 * 60_000;
const bucketSize = 5 * 60_000;
const day = 24 * 60 * 60_000;
type Incident = {
  at: number;
  engine: string;
  event: 'unavailable' | 'recovered' | 'fallback';
  reason?: OcrProblem;
};
type Bucket = { at: number; success: number; failed: number; elapsed: number };
type EngineState = {
  engine: OcrEngine;
  state: 'pending' | 'available' | 'unavailable';
  reason: OcrProblem | null;
  checkedAt: number | null;
  lastSuccess: number | null;
  latencyMs: number | null;
  blockedUntil: number;
  buckets: Bucket[];
};

export class OcrRouter implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OcrRouter.name);
  private readonly states: EngineState[];
  private readonly incidents: Incident[] = [];
  private start?: ReturnType<typeof setTimeout>;
  private timer?: ReturnType<typeof setInterval>;
  private probe: Promise<void> | null = null;
  private active = 0;
  private lastUsed: { engine: string; at: number } | null = null;

  constructor(engines: readonly OcrEngine[] = ocrEngines) {
    this.states = engines.map((engine) => ({
      engine,
      state: 'pending',
      reason: null,
      checkedAt: null,
      lastSuccess: null,
      latencyMs: null,
      blockedUntil: 0,
      buckets: [],
    }));
  }

  onModuleInit() {
    this.start = setTimeout(() => this.scheduleProbe(), 5_000);
    this.start.unref();
    this.timer = setInterval(() => this.scheduleProbe(), 60_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
    clearTimeout(this.start);
  }

  private addIncident(incident: Incident) {
    this.incidents.unshift(incident);
    if (this.incidents.length > 30) this.incidents.pop();
    if (incident.event !== 'fallback')
      this.logger.log(
        incident.engine +
          ' ' +
          incident.event +
          (incident.reason ? ' (' + incident.reason + ')' : ''),
      );
  }

  private result(
    state: EngineState,
    started: number,
    productive: boolean,
    problem: OcrProblem | null,
    empty = false,
  ) {
    const now = Date.now();
    const elapsed = now - started;
    state.checkedAt = now;
    state.latencyMs = elapsed;
    if (productive) {
      const at = Math.floor(now / bucketSize) * bucketSize;
      while (state.buckets.length && state.buckets[0]!.at < at - day) state.buckets.shift();
      let bucket = state.buckets.at(-1);
      if (!bucket || bucket.at !== at) {
        bucket = { at, success: 0, failed: 0, elapsed: 0 };
        state.buckets.push(bucket);
      }
      if (problem || empty) bucket.failed++;
      else bucket.success++;
      bucket.elapsed += elapsed;
    }
    if (problem) {
      if (state.state !== 'unavailable' || state.reason !== problem)
        this.addIncident({
          at: now,
          engine: state.engine.id,
          event: 'unavailable',
          reason: problem,
        });
      state.state = 'unavailable';
      state.reason = problem;
      state.blockedUntil = now + (problem === 'missing' ? probeInterval : 2 * 60_000);
    } else if (!empty) {
      if (state.state === 'unavailable')
        this.addIncident({ at: now, engine: state.engine.id, event: 'recovered' });
      state.state = 'available';
      state.reason = null;
      state.lastSuccess = now;
      state.blockedUntil = 0;
    }
  }

  private problem(error: unknown): OcrProblem {
    return error instanceof OcrFailure ? error.problem : 'failed';
  }

  private scheduleProbe() {
    const now = Date.now();
    const due = this.states.filter(
      (state) =>
        state.checkedAt === null ||
        (now >= state.blockedUntil && now - state.checkedAt >= probeInterval),
    );
    if (this.active || this.probe || !due.length) return;
    this.probe = this.check(due)
      .catch(() => this.logger.warn('OCR-Testbild konnte nicht erstellt werden.'))
      .finally(() => {
        this.probe = null;
      });
  }

  private async check(states: EngineState[]) {
    const sample = await sharp(
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="180">' +
          '<rect width="640" height="180" fill="white"/>' +
          '<text x="44" y="115" font-family="DejaVu Sans, sans-serif" font-size="68" fill="black">TEST 4826</text></svg>',
      ),
    )
      .png()
      .toBuffer();
    for (const state of states) {
      if (this.active) return;
      const started = Date.now();
      try {
        const answer = await state.engine.recognize(sample, started + 8_000);
        if (!answer.toUpperCase().replace(/\s/g, '').includes('TEST4826'))
          throw new OcrFailure('invalid');
        this.result(state, started, false, null);
      } catch (error) {
        this.result(state, started, false, this.problem(error));
      }
    }
  }

  readonly recognize: OcrReader = async (buffer, deadline) => {
    this.active++;
    try {
      await this.probe;
      const image = await prepareOcrImage(buffer);
      let empty: { text: string; engine: string } | null = null;
      for (const [index, state] of this.states.entries()) {
        const started = Date.now();
        if (state.blockedUntil > started || started >= deadline) continue;
        const backupAvailable = this.states
          .slice(index + 1)
          .some((other) => other.blockedUntil <= started);
        const attemptDeadline = backupAvailable
          ? Math.min(started + 10_000, Math.max(started + 1, deadline - 3_000))
          : deadline;
        try {
          const value = {
            text: await state.engine.recognize(image, attemptDeadline),
            engine: state.engine.id,
          };
          if (!value.text.trim()) {
            empty ??= value;
            this.result(state, started, true, null, true);
            continue;
          }
          this.result(state, started, true, null);
          if (index > 0 && this.lastUsed?.engine !== state.engine.id)
            this.addIncident({ at: Date.now(), engine: state.engine.id, event: 'fallback' });
          this.lastUsed = { engine: state.engine.id, at: Date.now() };
          return value;
        } catch (error) {
          this.result(state, started, true, this.problem(error));
        }
      }
      if (empty) return empty;
      throw new ServiceUnavailableException(
        'Die Belegerkennung ist momentan nicht verfügbar. Der Beleg bleibt gespeichert und kann manuell geprüft werden.',
      );
    } finally {
      this.active--;
    }
  };

  snapshot() {
    const since = Date.now() - day;
    const engines = this.states.map((state) => {
      const totals = { success: 0, failed: 0, elapsed: 0 };
      for (const bucket of state.buckets) {
        if (bucket.at + bucketSize <= since) continue;
        totals.success += bucket.success;
        totals.failed += bucket.failed;
        totals.elapsed += bucket.elapsed;
      }
      const attempts = totals.success + totals.failed;
      return {
        id: state.engine.id,
        label: state.engine.label,
        state: state.state,
        reason: state.reason,
        checkedAt: state.checkedAt,
        lastSuccess: state.lastSuccess,
        latencyMs: state.latencyMs,
        attempts,
        success: totals.success,
        averageMs: attempts ? Math.round(totals.elapsed / attempts) : null,
      };
    });
    return { engines, incidents: this.incidents, lastUsed: this.lastUsed };
  }
}
