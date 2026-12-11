import { OcrRouter } from '../operations/ocr-router.js';
import { ServerMonitor } from '../operations/server-monitor.js';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { PlatformService } from './platform.service.js';

@Controller('platform')
export class PlatformController {
  private readonly origin: string;
  private readonly secure: boolean;
  constructor(
    private readonly service: PlatformService,
    config: ConfigService,
    private readonly server: ServerMonitor,
    private readonly ocr: OcrRouter,
  ) {
    this.origin = config.get<string>('PLATFORM_URL') ?? 'http://127.0.0.1:5173';
    const url = new URL(this.origin);
    this.secure = config.get<string>('NODE_ENV') === 'production';
    if (url.origin !== this.origin || (this.secure && url.protocol !== 'https:'))
      throw new Error('PLATFORM_URL muss ein Origin sein; in Produktion ist HTTPS erforderlich.');
  }
  private write(req: Request, auth = false) {
    if (req.headers.origin !== this.origin)
      throw new ForbiddenException('Diese Anfrage stammt nicht von der Plattform.');
    this.service.limit(req.ip ?? 'unknown', auth);
  }
  private cookie(res: Response, value: string, maxAge: number) {
    res.cookie('reluvo_platform', value, {
      httpOnly: true,
      secure: this.secure,
      sameSite: 'strict',
      path: '/v1/platform',
      maxAge,
    });
  }
  @Post('auth/login')
  async login(
    @Req() req: Request,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.write(req, true);
    const result = await this.service.login(body);
    this.cookie(res, result.token, 8 * 60 * 60 * 1000);
    return result.user;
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
  @Get('auth/me')
  me(@Headers('cookie') cookie?: string) {
    return this.service.me(cookie);
  }
  @Patch('auth/profile')
  profile(@Req() req: Request, @Body() body: unknown) {
    this.write(req);
    return this.service.updateProfile(req.headers.cookie, body);
  }
  @Post('auth/logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.write(req);
    try {
      return await this.service.logout(req.headers.cookie);
    } finally {
      this.cookie(res, '', 0);
    }
  }
  @Post('auth/password')
  async password(
    @Req() req: Request,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.write(req, true);
    const result = await this.service.changePassword(req.headers.cookie, body);
    this.cookie(res, '', 0);
    return result;
  }
  @Get('operations')
  @Header('Cache-Control', 'no-store')
  async operations(@Headers('cookie') cookie?: string) {
    await this.service.authorizeOperations(cookie);
    return { server: this.server.snapshot(), ocr: this.ocr.snapshot() };
  }
  @Get('overview')
  overview(@Headers('cookie') cookie?: string) {
    return this.service.overview(cookie);
  }
  @Get('admins')
  admins(@Headers('cookie') cookie?: string) {
    return this.service.admins(cookie);
  }
  @Patch('admins/:id')
  update(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    this.write(req);
    return this.service.updateAdmin(req.headers.cookie, id, body);
  }
  @Get('invitations')
  invitations(@Headers('cookie') cookie?: string) {
    return this.service.invitations(cookie);
  }
  @Post('invitations')
  invite(@Req() req: Request, @Body() body: unknown) {
    this.write(req);
    return this.service.invite(req.headers.cookie, body);
  }
  @Post('invitations/:id/revoke')
  revoke(@Req() req: Request, @Param('id') id: string) {
    this.write(req);
    return this.service.revokeInvitation(req.headers.cookie, id);
  }
  @Post('auth/accept-invitation')
  accept(@Req() req: Request, @Body() body: unknown) {
    this.write(req, true);
    return this.service.accept(body);
  }
  @Get('audit')
  audit(@Headers('cookie') cookie: string | undefined, @Query('before') before?: string) {
    return this.service.auditEvents(cookie, before);
  }
}
