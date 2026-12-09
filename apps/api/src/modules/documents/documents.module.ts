import { Module } from '@nestjs/common';
import { CompanyModule } from '../../company/company.module.js';
import { PersonnelModule } from '../../personnel/personnel.module.js';
import {
  CompanyDocumentsController,
  DocumentUploadGuard,
  MobileDocumentsController,
  PlatformDocumentsController,
} from './documents.controller.js';
import { DocumentsService } from './documents.service.js';

@Module({
  imports: [CompanyModule, PersonnelModule],
  providers: [DocumentsService, DocumentUploadGuard],
  controllers: [CompanyDocumentsController, MobileDocumentsController, PlatformDocumentsController],
})
export class DocumentsModule {}
