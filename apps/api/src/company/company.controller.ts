import {
  Body,
  BadRequestException,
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
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { CompanyService } from './company.service.js';
import { imageUpload, type IncomingImage } from '../shared/company-image.js';
@Controller('company')
export class CompanyController {
  private origin: string;
  private secure: boolean;
  constructor(
    private service: CompanyService,
    config: ConfigService,
  ) {
    this.origin = config.get<string>('COMPANY_URL') ?? 'http://127.0.0.1:5174';
    this.secure = config.get<string>('NODE_ENV') === 'production';
    const u = new URL(this.origin);
    if (u.origin !== this.origin || (this.secure && u.protocol !== 'https:'))
      throw new Error('COMPANY_URL muss ein Origin sein; in Produktion HTTPS.');
  }
  private write(req: Request) {
    if (req.headers.origin !== this.origin)
      throw new ForbiddenException('Ungültiger Firmen-Origin.');
    this.service.limit(req.ip ?? 'unknown');
  }
  private cookie(res: Response, value: string, maxAge: number) {
    res.cookie('reluvo_company', value, {
      httpOnly: true,
      secure: this.secure,
      sameSite: 'strict',
      path: '/v1/company',
      maxAge,
    });
  }
  @Post('registrations')
  @UseInterceptors(imageUpload)
  register(@Req() r: Request, @Body() body: unknown, @UploadedFile() file?: IncomingImage) {
    this.write(r);
    if (r.is('multipart/form-data')) {
      const payload = (body as { payload?: unknown } | undefined)?.payload;
      if (typeof payload !== 'string') throw new BadRequestException('Firmenangaben fehlen.');
      try {
        body = JSON.parse(payload);
      } catch {
        throw new BadRequestException('Ungültige Firmenangaben.');
      }
    }
    return this.service.register(body, r.headers.cookie, file);
  }
  @Post('registrations/verify') verify(@Req() r: Request, @Body() body: unknown) {
    this.write(r);
    return this.service.verify(body);
  }
  @Post('auth/login') async login(
    @Req() r: Request,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.write(r);
    const result = await this.service.login(body);
    this.cookie(res, result.token, 28800000);
    return { ok: true };
  }
  @Post('auth/registration-login') async registrationLogin(
    @Req() r: Request,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.write(r);
    const result = await this.service.login(body, true);
    this.cookie(res, result.token, 900000);
    return { ok: true };
  }
  @Get('auth/activity')
  async idleStatus(@Headers('cookie') cookie?: string) {
    const { idleMs } = await this.service.activity(cookie, false);
    return { idleMs };
  }
  @Post('auth/activity')
  async renewSession(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (req.headers.origin !== this.origin) throw new ForbiddenException('Ungueltige Herkunft.');
    const { idleMs, token } = await this.service.activity(req.headers.cookie, true);
    this.cookie(res, token, 8 * 60 * 60 * 1000);
    return { idleMs };
  }
  @Get('auth/me') me(@Headers('cookie') cookie?: string) {
    return this.service.me(cookie);
  }
  @Post('auth/logout') async logout(@Req() r: Request, @Res({ passthrough: true }) res: Response) {
    this.write(r);
    try {
      return await this.service.logout(r.headers.cookie);
    } finally {
      this.cookie(res, '', 0);
    }
  }
  @Get('companies/:id/overview') overview(
    @Headers('cookie') cookie: string | undefined,
    @Param('id') id: string,
  ) {
    return this.service.overview(cookie, id);
  }
  @Get('companies/:id/me/photo') ownEmployeePhoto(
    @Headers('cookie') cookie: string | undefined,
    @Param('id') id: string,
  ) {
    return this.service.ownEmployeePhoto(cookie, id);
  }
  @Get('companies/:id/logo') logo(
    @Headers('cookie') cookie: string | undefined,
    @Param('id') id: string,
  ) {
    return this.service.logo(cookie, id);
  }
  @Post('companies/:id/logo')
  @UseInterceptors(imageUpload)
  uploadLogo(@Req() r: Request, @Param('id') id: string, @UploadedFile() file?: IncomingImage) {
    this.write(r);
    return this.service.logo(r.headers.cookie, id, { file });
  }
  @Delete('companies/:id/logo') removeLogo(@Req() r: Request, @Param('id') id: string) {
    this.write(r);
    return this.service.logo(r.headers.cookie, id, null);
  }
  @Get('companies/:id/settings') settings(
    @Headers('cookie') cookie: string | undefined,
    @Param('id') id: string,
  ) {
    return this.service.companySettings(cookie, id);
  }
  @Patch('companies/:id/settings') saveSettings(
    @Req() r: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    this.write(r);
    return this.service.platformEdit(r.headers.cookie, id, body, true);
  }
}
@Controller('platform/companies')
export class PlatformCompaniesController {
  private origin: string;
  constructor(
    private service: CompanyService,
    config: ConfigService,
  ) {
    this.origin = config.get<string>('PLATFORM_URL') ?? 'http://127.0.0.1:5173';
  }
  @Get() list(
    @Headers('cookie') cookie: string | undefined,
    @Query() query: Record<string, unknown>,
  ) {
    return this.service.platformList(cookie, query);
  }
  @Get('referral-codes') codes(
    @Headers('cookie') cookie: string | undefined,
    @Query() query: Record<string, unknown>,
  ) {
    return this.service.platformCodes(cookie, query);
  }
  @Post('referral-codes') createCode(@Req() req: Request, @Body() body: unknown) {
    if (req.headers.origin !== this.origin)
      throw new ForbiddenException('Ungültiger Plattform-Origin.');
    this.service.limit(req.ip ?? 'unknown', 'platform');
    return this.service.createCode(req.headers.cookie, body);
  }
  @Post('referral-codes/:id/disable') disableCode(@Req() req: Request, @Param('id') id: string) {
    if (req.headers.origin !== this.origin)
      throw new ForbiddenException('Ungültiger Plattform-Origin.');
    this.service.limit(req.ip ?? 'unknown', 'platform');
    return this.service.disableCode(req.headers.cookie, id);
  }
  @Patch(':id') status(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    if (req.headers.origin !== this.origin)
      throw new ForbiddenException('Ungültiger Plattform-Origin.');
    this.service.limit(req.ip ?? 'unknown', 'platform');
    return this.service.platformStatus(req.headers.cookie, id, body);
  }
  @Get(':id') detail(@Headers('cookie') cookie: string | undefined, @Param('id') id: string) {
    return this.service.platformDetail(cookie, id);
  }
  @Patch(':id/details') edit(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    if (req.headers.origin !== this.origin)
      throw new ForbiddenException('Ungültiger Plattform-Origin.');
    this.service.limit(req.ip ?? 'unknown', 'platform');
    return this.service.platformEdit(req.headers.cookie, id, body);
  }
  @Get(':id/deletion') preview(
    @Headers('cookie') cookie: string | undefined,
    @Param('id') id: string,
  ) {
    return this.service.platformDeletePreview(cookie, id);
  }
  @Post(':id/registration-confirmation') confirmRegistration(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    if (req.headers.origin !== this.origin)
      throw new ForbiddenException('Ungültiger Plattform-Origin.');
    this.service.limit('confirmation:' + (req.ip ?? 'unknown'), 'platform');
    return this.service.platformConfirmRegistration(req.headers.cookie, id, body);
  }
  @Delete(':id/deletion') deleteCompany(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    if (req.headers.origin !== this.origin)
      throw new ForbiddenException('Ungültiger Plattform-Origin.');
    this.service.limit(req.ip ?? 'unknown', 'platform');
    return this.service.platformDelete(req.headers.cookie, id, body);
  }
}
