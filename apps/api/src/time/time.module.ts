import { Module } from '@nestjs/common';
import { CompanyModule } from '../company/company.module.js';
import { PersonnelModule } from '../personnel/personnel.module.js';
import { MobileTimeController, TimeController } from './time.controller.js';
import { TimeService } from './time.service.js';

@Module({
  imports: [CompanyModule, PersonnelModule],
  providers: [TimeService],
  exports: [TimeService],
  controllers: [TimeController, MobileTimeController],
})
export class TimeModule {}
