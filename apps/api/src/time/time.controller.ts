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
import { CompanyService } from '../company/company.service.js';
import { isPlatformManagement, managementAccess } from '../shared/management-access.js';
import { TimeService } from './time.service.js';

@Controller(['company/companies/:companyId/time', 'platform/companies/:companyId/time'])
export class TimeController {
  constructor(
    private readonly time: TimeService,
    private readonly config: ConfigService,
    private readonly companies: CompanyService,
  ) {}

  private write(req: Request) {
    const platform = isPlatformManagement(req);
    const origin = platform
      ? this.config.get('PLATFORM_URL', 'http://127.0.0.1:5173')
      : this.config.get('COMPANY_URL', 'http://127.0.0.1:5174');
    if (req.headers.origin !== origin)
      throw new ForbiddenException('Ungültiger Ursprung der Anfrage.');
    this.companies.limit('time:' + (req.ip ?? 'unknown'), platform ? 'platform' : 'company');
    return managementAccess(req);
  }
  @Get() list(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.time.list(managementAccess(req), company, query);
  }
  @Get('report') report(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.time.adminReport(managementAccess(req), company, query);
  }
  @Get('employee-statement/:employeeId') employeeStatement(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('employeeId') employee: string,
    @Query('month') month: string,
  ) {
    return this.time.employeeStatement(managementAccess(req), company, employee, month);
  }
  @Get('backfills') backfills(@Req() req: Request, @Param('companyId') company: string) {
    return this.time.adminBackfills(managementAccess(req), company);
  }
  @Post('backfills') addBackfill(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Body() body: unknown,
  ) {
    return this.time.adminBackfills(this.write(req), company, body);
  }
  @Patch('backfills/:id') decideBackfill(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('id') key: string,
    @Body() body: unknown,
  ) {
    return this.time.decideBackfill(this.write(req), company, key, body);
  }
  @Patch('settings') settings(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Body() body: unknown,
  ) {
    return this.time.saveSettings(this.write(req), company, body);
  }
  @Get('entries/:id') detail(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
  ) {
    return this.time.adminDetail(managementAccess(req), company, id);
  }
  @Patch('entries/:id/approval') approval(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('id') key: string,
    @Body() body: unknown,
  ) {
    return this.time.setApproval(this.write(req), company, key, body);
  }
  @Post('entries/:id/corrections') correction(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.time.adminCorrection(this.write(req), company, id, body);
  }
  @Patch('entries/:id/corrections/:correction') decide(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
    @Param('correction') correction: string,
    @Body() body: unknown,
  ) {
    return this.time.decide(this.write(req), company, id, correction, body);
  }
}

@Controller('mobile/time')
export class MobileTimeController {
  constructor(private readonly time: TimeService) {}

  @Get() state(@Headers('authorization') header: string | undefined) {
    return this.time.mobileState(header);
  }
  @Get('report') report(
    @Headers('authorization') header: string | undefined,
    @Query() query: Record<string, unknown>,
  ) {
    return this.time.mobileReport(header, query);
  }
  @Get('backfills') backfills(@Headers('authorization') header: string | undefined) {
    return this.time.mobileBackfills(header);
  }
  @Post('backfills') addBackfill(
    @Headers('authorization') header: string | undefined,
    @Body() body: unknown,
  ) {
    return this.time.mobileBackfills(header, body);
  }
  @Post('actions') action(
    @Headers('authorization') header: string | undefined,
    @Body() body: unknown,
  ) {
    return this.time.action(header, body);
  }
  @Get('entries/:id') detail(
    @Headers('authorization') header: string | undefined,
    @Param('id') id: string,
  ) {
    return this.time.mobileDetail(header, id);
  }
  @Post('entries/:id/corrections') correction(
    @Headers('authorization') header: string | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.time.mobileCorrection(header, id, body);
  }
}
