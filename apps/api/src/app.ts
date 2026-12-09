import 'reflect-metadata';
import type { Request, Response, NextFunction } from 'express';
import type { NestApplicationOptions } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';

export async function createApplication(options: NestApplicationOptions = {}) {
  const app = await NestFactory.create(AppModule, { ...options, rawBody: true });
  app.setGlobalPrefix('v1');
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (
      req.path.startsWith('/v1/platform') ||
      req.path.startsWith('/v1/company') ||
      req.path.startsWith('/v1/mobile')
    )
      res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.enableShutdownHooks();

  const config = app.get(ConfigService);
  if (config.getOrThrow<boolean>('API_DOCS_ENABLED')) {
    const definition = new DocumentBuilder()
      .setTitle('ReluvoAI API')
      .setDescription(
        'ReluvoAI Plattform mit separater Superadmin-Anmeldung. Der Healthcheck bestätigt nur die Erreichbarkeit der Anwendung.',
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
