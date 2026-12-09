import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { CompanyService } from '../company/company.service.js';
import { ProjectsService } from './projects.service.js';
import { ArchiveService } from './archive.service.js';
import { isPlatformManagement, managementAccess } from '../shared/management-access.js';

@Controller(['company/companies/:companyId/projects', 'platform/companies/:companyId/projects'])
export class ProjectsController {
  private readonly origin: string;
  private readonly platformOrigin: string;
  constructor(
    private readonly projects: ProjectsService,
    private readonly companies: CompanyService,
    config: ConfigService,
  ) {
    this.origin = config.get<string>('COMPANY_URL') ?? 'http://127.0.0.1:5174';
    this.platformOrigin = config.get<string>('PLATFORM_URL') ?? 'http://127.0.0.1:5173';
  }
  private write(req: Request) {
    const platform = isPlatformManagement(req);
    if (req.headers.origin !== (platform ? this.platformOrigin : this.origin))
      throw new ForbiddenException('Ungültiger Ursprung der Anfrage.');
    this.companies.limit('projects:' + (req.ip ?? 'unknown'), platform ? 'platform' : 'company');
  }
  @Get() list(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.projects.list(managementAccess(req), company, query);
  }
  @Post() create(@Req() req: Request, @Param('companyId') company: string, @Body() body: unknown) {
    this.write(req);
    return this.projects.create(managementAccess(req), company, body);
  }
  @Get(':id') detail(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
  ) {
    return this.projects.detail(managementAccess(req), company, id);
  }
  @Patch(':id') update(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    this.write(req);
    return this.projects.update(managementAccess(req), company, id, body);
  }
  @Post(':id/status') status(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    this.write(req);
    return this.projects.archive(managementAccess(req), company, id, body);
  }
  @Get(':id/people') people(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.projects.people(managementAccess(req), company, id, query);
  }
  @Patch(':id/assignments/:employeeId') assignment(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
    @Param('employeeId') employee: string,
    @Body() body: unknown,
  ) {
    this.write(req);
    return this.projects.assignment(managementAccess(req), company, id, employee, body);
  }
}

@Controller('platform/companies/:companyId/archive/:kind')
export class ArchiveController {
  private readonly origin: string;
  constructor(
    private readonly archive: ArchiveService,
    private readonly companies: CompanyService,
    config: ConfigService,
  ) {
    this.origin = config.get<string>('PLATFORM_URL') ?? 'http://127.0.0.1:5173';
  }
  @Get() list(
    @Headers('cookie') cookie: string | undefined,
    @Param('companyId') company: string,
    @Param('kind') kind: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.archive.list(cookie, company, kind, query);
  }
  @Get(':id') preview(
    @Headers('cookie') cookie: string | undefined,
    @Param('companyId') company: string,
    @Param('kind') kind: string,
    @Param('id') id: string,
  ) {
    return this.archive.preview(cookie, company, kind, id);
  }
  @Delete(':id') remove(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('kind') kind: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    if (req.headers.origin !== this.origin)
      throw new ForbiddenException('Ungültiger Plattform-Origin.');
    this.companies.limit('archive:' + (req.ip ?? 'unknown'), 'platform');
    return this.archive.remove(req.headers.cookie, company, kind, id, body);
  }
}
