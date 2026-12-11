import { OperationsModule } from '../operations/operations.module.js';
import { Module } from '@nestjs/common';

import { PlatformService } from './platform.service.js';
import { PlatformController } from './platform.controller.js';
@Module({
  imports: [OperationsModule],
  providers: [PlatformService],
  controllers: [PlatformController],
})
export class PlatformModule {}
