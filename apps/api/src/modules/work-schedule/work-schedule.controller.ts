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
import { PersonnelService } from '../../personnel/personnel.service.js';
import { isPlatformManagement } from '../../shared/management-access.js';
import { WorkScheduleService, type Access } from './work-schedule.service.js';

@Controller([
  'company/companies/:companyId/work-schedule',
  'platform/companies/:companyId/work-schedule',
])
export class WorkScheduleController {
  constructor(
    private readonly schedule: WorkScheduleService,
    private readonly config: ConfigService,
    private readonly personnel: PersonnelService,
  ) {}
  private access(req: Request, company: string, write = false): Access {
    const platform = isPlatformManagement(req);
    if (write) {
      if (platform) throw new ForbiddenException('Nur Firmenadmins bearbeiten den Arbeitsplan.');
      if (req.headers.origin !== this.config.get('COMPANY_URL', 'http://127.0.0.1:5174'))
        throw new ForbiddenException('Ungültiger Ursprung der Anfrage.');
      this.personnel.limit('schedule:' + company + ':' + (req.ip ?? 'unknown'), 600);
    }
    return { role: platform ? 'platform' : 'company', company, cookie: req.headers.cookie };
  }
  @Get() view(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.schedule.view(this.access(req, company), query);
  }
  @Patch('team-visibility') visibility(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Body() body: unknown,
  ) {
    const platform = isPlatformManagement(req);
    const expected = this.config.get(
      platform ? 'PLATFORM_URL' : 'COMPANY_URL',
      platform ? 'http://127.0.0.1:5173' : 'http://127.0.0.1:5174',
    );
    if (req.headers.origin !== expected)
      throw new ForbiddenException('Ungültiger Ursprung der Anfrage.');
    this.personnel.limit('schedule-visibility:' + company + ':' + (req.ip ?? 'unknown'), 120);
    return this.schedule.setTeamVisibility(this.access(req, company), body);
  }
  @Post('weeks/:week/draft') draft(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('week') week: string,
  ) {
    return this.schedule.draft(this.access(req, company, true), week);
  }
  @Post('versions/:version/shifts') add(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('version') version: string,
    @Body() body: unknown,
  ) {
    return this.schedule.saveShift(this.access(req, company, true), version, body);
  }
  @Patch('versions/:version/shifts/:id') edit(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('version') version: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.schedule.saveShift(this.access(req, company, true), version, body, id);
  }
  @Delete('versions/:version/shifts/:id') remove(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('version') version: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.schedule.removeShift(this.access(req, company, true), version, id, body);
  }
  @Post('versions/:version/publish') publish(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('version') version: string,
    @Body() body: unknown,
  ) {
    return this.schedule.publish(this.access(req, company, true), version, body);
  }
}
@Controller('mobile/work-schedule')
export class MobileWorkScheduleController {
  constructor(private readonly schedule: WorkScheduleService) {}
  @Get('team') team(
    @Headers('authorization') token: string | undefined,
    @Query() query: Record<string, unknown>,
  ) {
    return this.schedule.team(token, query);
  }
  @Get() view(
    @Headers('authorization') token: string | undefined,
    @Query() query: Record<string, unknown>,
  ) {
    return this.schedule.view({ role: 'employee', token }, query);
  }
}
