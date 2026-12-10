import { Module } from '@nestjs/common';
import { CompanyModule } from '../company/company.module.js';
import { ProjectsService } from './projects.service.js';
import { ArchiveService } from './archive.service.js';
import { ProjectsController, ArchiveController } from './projects.controller.js';

@Module({
  imports: [CompanyModule],
  providers: [ProjectsService, ArchiveService],
  controllers: [ProjectsController, ArchiveController],
})
export class ProjectsModule {}
