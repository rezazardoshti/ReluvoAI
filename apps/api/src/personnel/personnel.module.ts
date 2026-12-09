import { Module } from '@nestjs/common';
import { CompanyModule } from '../company/company.module.js';
import { PersonnelService } from './personnel.service.js';
import { PersonnelController, MobileController } from './personnel.controller.js';
@Module({
  imports: [CompanyModule],
  providers: [PersonnelService],
  exports: [PersonnelService],
  controllers: [PersonnelController, MobileController],
})
export class PersonnelModule {}
