import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { PersonnelService } from '../../personnel/personnel.service.js';
import { isPlatformManagement } from '../../shared/management-access.js';
import { AbsencesService, type AbsenceAccess } from './absences.service.js';
@Controller(['company/companies/:companyId/absences', 'platform/companies/:companyId/absences'])
export class AbsencesController {
  constructor(
    private readonly svc: AbsencesService,
    private readonly config: ConfigService,
    private readonly people: PersonnelService,
  ) {}
  private access(r: Request, c: string, write = false): AbsenceAccess {
    const platform = isPlatformManagement(r);
    if (write) {
      if (platform)
        throw new ForbiddenException('Der Support kann ausschließlich Aktivitäten lesen.');
      if (r.headers.origin !== this.config.get('COMPANY_URL', 'http://127.0.0.1:5174'))
        throw new ForbiddenException('Ungültiger Ursprung.');
      this.people.limit('absence:' + r.ip, 120);
    }
    return { role: platform ? 'platform' : 'company', company: c, cookie: r.headers.cookie };
  }
  @Get() view(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Query() q: Record<string, unknown>,
  ) {
    return this.svc.view(this.access(r, c), q);
  }
  @Get('options') options(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Query('q') q: unknown,
  ) {
    return this.svc.options(this.access(r, c), q);
  }
  @Get('leave-overview') leaveOverview(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Query() q: Record<string, unknown>,
  ) {
    return this.svc.leaveOverview(this.access(r, c), q);
  }
  @Get(':id') detail(@Req() r: Request, @Param('companyId') c: string, @Param('id') id: string) {
    return this.svc.detail(this.access(r, c), id);
  }
  @Post('preview') preview(@Req() r: Request, @Param('companyId') c: string, @Body() b: unknown) {
    return this.svc.preview(this.access(r, c, true), b);
  }
  @Post('calendars') calendar(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Body() b: unknown,
  ) {
    return this.svc.saveCalendar(this.access(r, c, true), b);
  }
  @Post('accounts') account(@Req() r: Request, @Param('companyId') c: string, @Body() b: unknown) {
    return this.svc.saveAccount(this.access(r, c, true), b);
  }
  @Post() save(@Req() r: Request, @Param('companyId') c: string, @Body() b: unknown) {
    return this.svc.save(this.access(r, c, true), b);
  }
  @Patch(':id') edit(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    return this.svc.save(this.access(r, c, true), b, id);
  }
  @Post(':id/action') action(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    return this.svc.transition(this.access(r, c, true), id, b);
  }
}
@Controller('mobile/absences')
export class MobileAbsencesController {
  constructor(
    private readonly svc: AbsencesService,
    private readonly people: PersonnelService,
  ) {}
  private access(token: string | undefined, write = false): AbsenceAccess {
    if (write) this.people.limit('absence-mobile:' + String(token).slice(-24), 120);
    return { role: 'employee', token };
  }
  @Get() view(
    @Headers('authorization') t: string | undefined,
    @Query() q: Record<string, unknown>,
  ) {
    return this.svc.view(this.access(t), q);
  }
  @Get('leave-overview') leaveOverview(
    @Headers('authorization') t: string | undefined,
    @Query() q: Record<string, unknown>,
  ) {
    return this.svc.leaveOverview(this.access(t), q);
  }
  @Get(':id') detail(@Headers('authorization') t: string | undefined, @Param('id') id: string) {
    return this.svc.detail(this.access(t), id);
  }
  @Post('preview') preview(@Headers('authorization') t: string | undefined, @Body() b: unknown) {
    return this.svc.preview(this.access(t, true), b);
  }
  @Post() save(@Headers('authorization') t: string | undefined, @Body() b: unknown) {
    return this.svc.save(this.access(t, true), b);
  }
  @Patch(':id') edit(
    @Headers('authorization') t: string | undefined,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    return this.svc.save(this.access(t, true), b, id);
  }
  @Post(':id/action') action(
    @Headers('authorization') t: string | undefined,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    return this.svc.transition(this.access(t, true), id, b);
  }
}
