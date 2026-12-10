import { Module } from '@nestjs/common';
import { CompanyModule } from '../../company/company.module.js';
import { PersonnelModule } from '../../personnel/personnel.module.js';
import {
  MobileWorkScheduleController,
  WorkScheduleController,
} from './work-schedule.controller.js';
import { WorkScheduleService } from './work-schedule.service.js';

@Module({
  imports: [CompanyModule, PersonnelModule],
  providers: [WorkScheduleService],
  controllers: [WorkScheduleController, MobileWorkScheduleController],
})
export class WorkScheduleModule {}
