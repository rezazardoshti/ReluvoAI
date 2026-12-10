import { Module } from '@nestjs/common';
import { CompanyModule } from '../../company/company.module.js';
import { PersonnelModule } from '../../personnel/personnel.module.js';
import { AbsencesService } from './absences.service.js';
import { AbsencesController, MobileAbsencesController } from './absences.controller.js';
@Module({
  imports: [CompanyModule, PersonnelModule],
  providers: [AbsencesService],
  controllers: [AbsencesController, MobileAbsencesController],
})
export class AbsencesModule {}
