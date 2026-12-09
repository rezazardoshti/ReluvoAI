import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Ip,
  Param,
  Post,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RecoveryService } from './recovery.service.js';

@Controller()
export class RecoveryController {
  constructor(
    private readonly recovery: RecoveryService,
    private readonly config: ConfigService,
  ) {}

  private companyOrigin(origin: string | undefined) {
    if (origin !== this.config.get('COMPANY_URL', 'http://127.0.0.1:5174'))
      throw new ForbiddenException('Ungültiger Ursprung der Anfrage.');
  }

  @Post('company/auth/recovery/request')
  companyRequest(
    @Body() value: unknown,
    @Ip() ip: string,
    @Headers('origin') origin: string | undefined,
  ) {
    this.companyOrigin(origin);
    return this.recovery.requestCompany(value, ip);
  }

  @Post('company/auth/recovery/reset')
  companyReset(
    @Body() value: unknown,
    @Ip() ip: string,
    @Headers('origin') origin: string | undefined,
  ) {
    this.companyOrigin(origin);
    return this.recovery.resetCompany(value, ip);
  }

  @Post('platform/companies/:companyId/password-recovery')
  platformRequest(
    @Param('companyId') company: string,
    @Headers('cookie') cookie: string | undefined,
    @Headers('origin') origin: string | undefined,
    @Ip() ip: string,
  ) {
    if (origin !== this.config.get('PLATFORM_URL', 'http://127.0.0.1:5173'))
      throw new ForbiddenException('Ungültiger Ursprung der Anfrage.');
    return this.recovery.requestCompanySupport(cookie, company, ip);
  }

  @Post('mobile/auth/recovery/request')
  employeeRequest(@Body() value: unknown, @Ip() ip: string) {
    return this.recovery.requestEmployee(value, ip);
  }

  @Post('mobile/auth/recovery/reset')
  employeeReset(@Body() value: unknown, @Ip() ip: string) {
    return this.recovery.resetEmployee(value, ip);
  }

  @Get('mobile/auth/recovery/email')
  emailStatus(@Headers('authorization') header: string | undefined) {
    return this.recovery.emailStatus(header);
  }

  @Post('mobile/auth/recovery/email/request')
  verificationRequest(@Headers('authorization') header: string | undefined, @Ip() ip: string) {
    return this.recovery.requestVerification(header, ip);
  }

  @Post('mobile/auth/recovery/email/confirm')
  verificationConfirm(
    @Headers('authorization') header: string | undefined,
    @Body() value: unknown,
    @Ip() ip: string,
  ) {
    return this.recovery.verifyEmployee(header, value, ip);
  }
}
