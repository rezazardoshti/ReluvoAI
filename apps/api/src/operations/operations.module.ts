import { Module } from '@nestjs/common';
import { ServerMonitor } from './server-monitor.js';
import { OcrRouter } from './ocr-router.js';

@Module({
  providers: [ServerMonitor, { provide: OcrRouter, useFactory: () => new OcrRouter() }],
  exports: [ServerMonitor, OcrRouter],
})
export class OperationsModule {}
