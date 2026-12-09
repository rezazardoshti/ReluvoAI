import { BillingModule } from './billing/billing.module.js';
import { FinanceModule } from './finance/finance.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { fileURLToPath } from 'node:url';
import { AbsencesModule } from './modules/absences/absences.module.js';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateEnvironment } from './config/environment.js';
import { DatabaseModule } from './shared/database.module.js';
import { PersonnelModule } from './personnel/personnel.module.js';
import { CompanyModule } from './company/company.module.js';
import { PlatformModule } from './platform/platform.module.js';
import { HealthModule } from './health/health.module.js';
import { ProjectsModule } from './projects/projects.module.js';
import { TimeModule } from './time/time.module.js';
import { DocumentsModule } from './modules/documents/documents.module.js';
import { RecoveryModule } from './recovery/recovery.module.js';
import { WorkScheduleModule } from './modules/work-schedule/work-schedule.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: fileURLToPath(new URL('../.env', import.meta.url)),
      validate: validateEnvironment,
    }),
    DatabaseModule,
    HealthModule,
    PlatformModule,
    CompanyModule,
    PersonnelModule,
    ProjectsModule,
    TimeModule,
    DocumentsModule,
    AbsencesModule,
    WorkScheduleModule,
    RecoveryModule,
    NotificationsModule,
    FinanceModule,
    BillingModule,
  ],
})
export class AppModule {}
