import {
  Body,
  Controller,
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
import { NotificationsService, type NotificationAccess } from './notifications.service.js';
@Controller('company/companies/:companyId/notifications')
export class CompanyNotificationsController {
  constructor(
    private readonly svc: NotificationsService,
    private readonly config: ConfigService,
  ) {}
  private access(r: Request, company: string, write = false): NotificationAccess {
    if (write && r.headers.origin !== this.config.get('COMPANY_URL', 'http://127.0.0.1:5174'))
      throw new ForbiddenException('Ungültiger Ursprung.');
    return { company, cookie: r.headers.cookie };
  }
  @Get() list(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Query() q: Record<string, unknown>,
  ) {
    return this.svc.list(this.access(r, c), q);
  }
  @Get('preferences') preferences(@Req() r: Request, @Param('companyId') c: string) {
    return this.svc.preferences(this.access(r, c));
  }
  @Patch('preferences') save(@Req() r: Request, @Param('companyId') c: string, @Body() b: unknown) {
    return this.svc.savePreferences(this.access(r, c, true), b);
  }
  @Patch('read-all') readAll(@Req() r: Request, @Param('companyId') c: string, @Body() b: unknown) {
    return this.svc.readAll(this.access(r, c, true), b);
  }
  @Post(':id/open') open(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
  ) {
    return this.svc.target(this.access(r, c, true), id);
  }
  @Patch(':id/read') read(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
  ) {
    return this.svc.mark(this.access(r, c, true), id);
  }
  @Patch(':id/hide') hide(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
  ) {
    return this.svc.mark(this.access(r, c, true), id, true);
  }
}
@Controller('mobile/notifications')
export class MobileNotificationsController {
  constructor(private readonly svc: NotificationsService) {}
  @Get() list(
    @Headers('authorization') token: string | undefined,
    @Query() q: Record<string, unknown>,
  ) {
    return this.svc.list({ token }, q);
  }
  @Get('preferences') preferences(@Headers('authorization') token: string | undefined) {
    return this.svc.preferences({ token });
  }
  @Patch('preferences') save(
    @Headers('authorization') token: string | undefined,
    @Body() b: unknown,
  ) {
    return this.svc.savePreferences({ token }, b);
  }
  @Post('devices') device(@Headers('authorization') token: string | undefined, @Body() b: unknown) {
    return this.svc.register({ token }, b);
  }
  @Post(':id/open') open(
    @Headers('authorization') token: string | undefined,
    @Param('id') id: string,
  ) {
    return this.svc.target({ token }, id);
  }
  @Patch(':id/read') read(
    @Headers('authorization') token: string | undefined,
    @Param('id') id: string,
  ) {
    return this.svc.mark({ token }, id);
  }
  @Patch('read-all') readAll(
    @Headers('authorization') token: string | undefined,
    @Body() b: unknown,
  ) {
    return this.svc.readAll({ token }, b);
  }
}
