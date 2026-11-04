import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createApplication } from './app.js';

async function bootstrap() {
  const app = await createApplication();
  const config = app.get(ConfigService);
  try {
    await app.listen(config.getOrThrow<number>('API_PORT'), config.getOrThrow<string>('API_HOST'));
    Logger.log('ReluvoAI API gestartet. Healthcheck: /v1/health', 'Bootstrap');
  } catch (error) {
    await app.close();
    throw error;
  }
}

bootstrap().catch((error: unknown) => {
  Logger.error(error instanceof Error ? error.message : 'API-Start fehlgeschlagen.', 'Bootstrap');
  process.exitCode = 1;
});
