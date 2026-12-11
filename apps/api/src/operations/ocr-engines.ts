import { access, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import { financeTools } from '../finance/finance-output.js';

const { createWorker } = createRequire(import.meta.url)('tesseract.js') as {
  createWorker: (
    languages: string[],
    mode: number,
    options: Record<string, unknown>,
  ) => Promise<{
    recognize: (input: Buffer) => Promise<{ data: { text: string } }>;
    terminate: () => Promise<unknown>;
  }>;
};

async function wasmOcr(buffer: Buffer, deadline: number) {
  const languagePath = join(financeTools, 'lang');
  try {
    await Promise.all(
      ['deu', 'eng'].map((lang) => access(join(languagePath, lang + '.traineddata'))),
    );
  } catch {
    throw new OcrFailure('missing');
  }
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expired = false;
  const timedOut = () => new OcrFailure('timeout');
  if (deadline <= Date.now()) throw timedOut();
  try {
    const recognition = new Promise<string>((resolve, reject) => {
      timer = setTimeout(() => reject(timedOut()), deadline - Date.now());
      void createWorker(['deu', 'eng'], 1, {
        langPath: languagePath,
        gzip: false,
        cacheMethod: 'none',
        errorHandler: () => reject(new OcrFailure('failed')),
      })
        .then(async (initialized) => {
          if (expired) {
            await initialized.terminate();
            return;
          }
          worker = initialized;
          resolve((await initialized.recognize(buffer)).data.text);
        })
        .catch(reject);
    });
    return await recognition;
  } finally {
    expired = true;
    if (timer) clearTimeout(timer);
    await worker?.terminate();
  }
}

const exec = promisify(execFile);
export type OcrProblem = 'missing' | 'timeout' | 'failed' | 'invalid';
export class OcrFailure extends Error {
  constructor(readonly problem: OcrProblem) {
    super(problem);
  }
}

async function nativeOcr(buffer: Buffer, deadline: number) {
  const temp = await mkdtemp(join(tmpdir(), 'reluvo-native-ocr-'));
  try {
    const source = join(temp, 'source.png');
    await writeFile(source, buffer);
    const timeout = deadline - Date.now();
    if (timeout <= 0) throw new OcrFailure('timeout');
    const result = await exec('tesseract', [source, 'stdout', '-l', 'deu+eng', '--oem', '1'], {
      timeout,
      maxBuffer: 2 * 1024 * 1024,
      windowsHide: true,
      env: { ...process.env, OMP_THREAD_LIMIT: '1' },
    });
    return result.stdout;
  } catch (reason) {
    if (reason instanceof OcrFailure) throw reason;
    const error = reason as NodeJS.ErrnoException & { killed?: boolean; stderr?: string };
    if (
      error.code === 'ENOENT' ||
      /failed loading language|error opening data file/i.test(error.stderr ?? '')
    )
      throw new OcrFailure('missing');
    throw new OcrFailure(error.killed ? 'timeout' : 'failed');
  } finally {
    await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

export function prepareOcrImage(buffer: Buffer) {
  return sharp(buffer, { limitInputPixels: 40000000 })
    .rotate()
    .resize({ width: 2200, height: 3000, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#fff' })
    .png()
    .toBuffer();
}

export type OcrEngine = {
  id: string;
  label: string;
  recognize: (image: Buffer, deadline: number) => Promise<string>;
};
export type OcrReader = (
  image: Buffer,
  deadline: number,
) => Promise<{ text: string; engine: string }>;

export const ocrEngines: readonly OcrEngine[] = [
  { id: 'tesseract-7-deu-eng', label: 'Tesseract.js · Deutsch / Englisch', recognize: wasmOcr },
  {
    id: 'tesseract-native-deu-eng',
    label: 'Tesseract nativ · Deutsch / Englisch',
    recognize: nativeOcr,
  },
];
