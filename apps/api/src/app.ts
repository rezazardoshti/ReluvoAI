import 'reflect-metadata';
import type { NestApplicationOptions } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';

export async function createApplication(options: NestApplicationOptions = {}) {
  const app = await NestFactory.create(AppModule, options);
  app.setGlobalPrefix('v1');
  app.enableShutdownHooks();

  const config = app.get(ConfigService);
  if (config.getOrThrow<boolean>('API_DOCS_ENABLED')) {
    const definition = new DocumentBuilder()
      .setTitle('ReluvoAI API')
      .setDescription(
        'Technisches Grundgerüst. Keine Anmeldung, Datenbank oder Fachmodule. Der Healthcheck bestätigt nur die Erreichbarkeit der Anwendung.',
      )
      .setVersion('0.0.0')
      .build();
    const document = SwaggerModule.createDocument(app, definition);
    SwaggerModule.setup('docs', app, document, {
      jsonDocumentUrl: 'openapi.json',
      raw: ['json'],
      customSiteTitle: 'ReluvoAI · API-Dokumentation',
      swaggerOptions: { persistAuthorization: false },
    });
  }

  return app;
}
