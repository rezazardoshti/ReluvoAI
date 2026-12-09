import { DashboardWorker } from './dashboard-worker.js';
import { Module } from '@nestjs/common';
import { CompanyModule } from '../company/company.module.js';
import { PersonnelModule } from '../personnel/personnel.module.js';
import { RecoveryController } from './recovery.controller.js';
import { RecoveryMail } from './recovery-mail.js';
import { RecoveryService } from './recovery.service.js';

@Module({
  imports: [CompanyModule, PersonnelModule],
  controllers: [RecoveryController],
  providers: [DashboardWorker, RecoveryMail, RecoveryService],
})
export class RecoveryModule {}
