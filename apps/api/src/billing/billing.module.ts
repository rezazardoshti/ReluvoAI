import { RecoveryMail } from '../recovery/recovery-mail.js';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { CompanyModule } from '../company/company.module.js';
import { PersonnelModule } from '../personnel/personnel.module.js';
import { BillingService } from './billing.service.js';
import { BillingController } from './billing.controller.js';
import { BillingGuard } from './billing.guard.js';
import { StripeProvider } from './stripe-provider.js';
@Module({
  imports: [CompanyModule, PersonnelModule],
  controllers: [BillingController],
  providers: [
    RecoveryMail,
    BillingService,
    StripeProvider,
    { provide: APP_GUARD, useClass: BillingGuard },
  ],
})
export class BillingModule {}
