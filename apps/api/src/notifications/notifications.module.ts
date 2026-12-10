import { Module } from '@nestjs/common';
import { CompanyModule } from '../company/company.module.js';
import { PersonnelModule } from '../personnel/personnel.module.js';
import { NotificationsService } from './notifications.service.js';
import { NotificationsWorker } from './notifications.worker.js';
import {
  CompanyNotificationsController,
  MobileNotificationsController,
} from './notifications.controller.js';
@Module({
  imports: [CompanyModule, PersonnelModule],
  providers: [NotificationsService, NotificationsWorker],
  controllers: [CompanyNotificationsController, MobileNotificationsController],
})
export class NotificationsModule {}
