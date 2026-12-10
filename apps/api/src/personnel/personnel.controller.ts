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
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { PersonnelService } from './personnel.service.js';
import { isPlatformManagement, managementAccess } from '../shared/management-access.js';
import { imageUpload, type IncomingImage } from '../shared/company-image.js';
@Controller(['company/companies/:companyId/staff', 'platform/companies/:companyId/staff'])
export class PersonnelController {
  private origin: string;
  private platformOrigin: string;
  constructor(
    private service: PersonnelService,
    config: ConfigService,
  ) {
    this.origin = config.get<string>('COMPANY_URL') ?? 'http://127.0.0.1:5174';
    this.platformOrigin = config.get<string>('PLATFORM_URL') ?? 'http://127.0.0.1:5173';
  }
  private write(r: Request) {
    const platform = isPlatformManagement(r);
    if (r.headers.origin !== (platform ? this.platformOrigin : this.origin))
      throw new ForbiddenException('Ungültiger Ursprung der Anfrage.');
    this.service.limit((platform ? 'platform-staff:' : 'staff:') + r.ip, 100);
  }
  @Get('access') access(@Req() r: Request, @Param('companyId') c: string) {
    return this.service.access(managementAccess(r), c);
  }
  @Patch('access/:member') permission(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('member') m: string,
    @Body() b: unknown,
  ) {
    this.write(r);
    return this.service.permission(managementAccess(r), c, m, b);
  }
  @Get() list(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Query('q') q?: string,
    @Query('status') s?: string,
    @Query('after') a?: string,
  ) {
    return this.service.list(managementAccess(r), c, q, s, a);
  }
  @Post() create(@Req() r: Request, @Param('companyId') c: string, @Body() b: unknown) {
    this.write(r);
    return this.service.create(managementAccess(r), c, b);
  }
  @Get(':id') detail(@Req() r: Request, @Param('companyId') c: string, @Param('id') id: string) {
    return this.service.detail(managementAccess(r), c, id);
  }
  @Get(':id/photo') photo(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
  ) {
    return this.service.photo(managementAccess(r), c, id);
  }
  @Post(':id/photo')
  @UseInterceptors(imageUpload)
  uploadPhoto(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
    @UploadedFile() file?: IncomingImage,
  ) {
    this.write(r);
    return this.service.photo(managementAccess(r), c, id, { file });
  }
  @Delete(':id/photo') removePhoto(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
  ) {
    this.write(r);
    return this.service.photo(managementAccess(r), c, id, null);
  }
  @Patch(':id') update(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    this.write(r);
    return this.service.update(managementAccess(r), c, id, b);
  }
  @Post(':id/identity-correction') correctIdentity(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    this.write(r);
    return this.service.correctIdentity(managementAccess(r), c, id, b);
  }
  @Post(':id/status') status(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    this.write(r);
    return this.service.status(managementAccess(r), c, id, b);
  }
  @Post(':id/access') issue(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    this.write(r);
    this.service.limit('issue:' + r.ip, 10);
    return this.service.issue(managementAccess(r), c, id, b);
  }
  @Post(':id/contracts') contract(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    this.write(r);
    return this.service.contract(managementAccess(r), c, id, undefined, b);
  }
  @Patch(':id/contracts/:contractId') changeContract(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
    @Param('contractId') k: string,
    @Body() b: unknown,
  ) {
    this.write(r);
    return this.service.contract(managementAccess(r), c, id, k, b);
  }
}
@Controller('mobile')
export class MobileController {
  constructor(private service: PersonnelService) {}
  private write(r: Request) {
    this.service.limit('mobile-write:' + r.ip, 100);
  }
  @Post('auth/login') login(@Req() r: Request, @Body() b: unknown) {
    return this.service.mobileLogin(b, r.ip ?? 'unknown');
  }
  @Get('auth/activity') idleStatus(@Headers('authorization') a?: string) {
    return this.service.mobileActivity(a, false);
  }
  @Post('auth/activity') renewSession(@Headers('authorization') a?: string) {
    return this.service.mobileActivity(a, true);
  }
  @Get('auth/me') me(@Headers('authorization') a?: string) {
    return this.service.mobileMe(a);
  }
  @Post('auth/logout') logout(@Req() r: Request) {
    this.write(r);
    return this.service.mobileLogout(r.headers.authorization);
  }
  @Post('auth/password') password(@Req() r: Request, @Body() b: unknown) {
    this.write(r);
    this.service.limit('mobile-password:' + r.ip, 10);
    return this.service.mobilePassword(r.headers.authorization, b);
  }
  @Patch('profile') profile(@Req() r: Request, @Body() b: unknown) {
    this.write(r);
    return this.service.mobileProfile(r.headers.authorization, b);
  }
  @Get('profile/photo') photo(@Headers('authorization') a?: string) {
    return this.service.mobilePhoto(a);
  }
  @Get('sessions') sessions(@Headers('authorization') a?: string) {
    return this.service.sessions(a);
  }
  @Post('sessions/:id/revoke') revoke(@Req() r: Request, @Param('id') id: string) {
    this.write(r);
    return this.service.revoke(r.headers.authorization, id);
  }
  @Get('security-history') history(@Headers('authorization') a?: string) {
    return this.service.mobileHistory(a);
  }
}
