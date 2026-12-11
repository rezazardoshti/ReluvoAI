import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { OcrFailure } from '../dist/operations/ocr-engines.js';
import { OcrRouter } from '../dist/operations/ocr-router.js';

test('OCR wechselt im gleichen Auftrag zum Ersatz und probiert nach der Wartezeit wieder primär', async (t) => {
  const sample = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#fff' } })
    .png()
    .toBuffer();
  const calls = [];
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  let broken = true;
  const router = new OcrRouter([
    {
      id: 'primary',
      label: 'Primary',
      async recognize() {
        calls.push('primary');
        if (broken) throw new OcrFailure('timeout');
        return 'Rechnung A';
      },
    },
    {
      id: 'backup',
      label: 'Backup',
      async recognize() {
        calls.push('backup');
        return 'Rechnung A';
      },
    },
  ]);

  const extract = () => router.recognize(sample, now + 30_000);
  assert.equal((await extract()).engine, 'backup');
  assert.equal((await extract()).engine, 'backup');
  assert.deepEqual(calls, ['primary', 'backup', 'backup']);
  assert.deepEqual(
    router.snapshot().incidents.map(({ event }) => event),
    ['fallback', 'unavailable'],
  );
  assert.equal(router.snapshot().engines[0].reason, 'timeout');
  assert.equal(router.snapshot().engines[1].success, 2);

  broken = false;
  now += 121_000;
  assert.equal((await extract()).engine, 'primary');
  assert.equal(router.snapshot().incidents[0].event, 'recovered');
  assert.equal(router.snapshot().lastUsed.engine, 'primary');
});
