import { RecoveryMail } from '../recovery/recovery-mail.js';
import { Module } from '@nestjs/common';
import { CompanyService } from './company.service.js';
import { CompanyController, PlatformCompaniesController } from './company.controller.js';

@Module({
  exports: [CompanyService],
  providers: [CompanyService, RecoveryMail],
  controllers: [CompanyController, PlatformCompaniesController],
})
export class CompanyModule {}
