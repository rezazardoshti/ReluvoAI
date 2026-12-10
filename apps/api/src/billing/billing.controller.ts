import {
  Controller,
  Get,
  Post,
  Body,
  Req,
  Param,
  Query,
  Headers,
  ForbiddenException,
  RawBodyRequest,
} from '@nestjs/common';
import type { Request } from 'express';
import { ConfigService } from '@nestjs/config';
import { BillingService } from './billing.service.js';
import { CompanyService } from '../company/company.service.js';
@Controller()
export class BillingController {
  constructor(
    private readonly billing: BillingService,
    private readonly config: ConfigService,
    private readonly companies: CompanyService,
  ) {}
  private write(r: Request, platform = false) {
    if (
      r.headers.origin !==
      this.config.get(
        platform ? 'PLATFORM_URL' : 'COMPANY_URL',
        platform ? 'http://127.0.0.1:5173' : 'http://127.0.0.1:5174',
      )
    )
      throw new ForbiddenException('Ungültiger Ursprung der Anfrage.');
    this.companies.limit('billing:' + (r.ip ?? 'unknown'), platform ? 'platform' : 'company');
  }
  @Post('platform/billing/companies/:cid/versions/:id/:action')
  platformVersion(
    @Req() r: Request,
    @Param('cid') cid: string,
    @Param('id') id: string,
    @Param('action') action: string,
  ) {
    this.write(r, true);
    return this.billing.contractAction(r.headers.cookie, cid, id, action, true);
  }
  @Post('company/companies/:cid/billing/versions/:id/:action')
  companyVersion(
    @Req() r: Request,
    @Param('cid') cid: string,
    @Param('id') id: string,
    @Param('action') action: string,
  ) {
    this.write(r);
    return this.billing.contractAction(r.headers.cookie, cid, id, action, false);
  }
  @Post('company/companies/:cid/language') companyLanguage(
    @Req() r: Request,
    @Param('cid') cid: string,
    @Body('language') lang: unknown,
  ) {
    this.write(r);
    return this.billing.recordLanguage(r.headers.cookie, cid, lang);
  }
  @Post('mobile/language') mobileLanguage(
    @Headers('authorization') h: string | undefined,
    @Body('language') lang: unknown,
  ) {
    return this.billing.recordLanguage(h, null, lang);
  }
  @Get('billing/catalog') catalog() {
    return this.billing.publicCatalog();
  }
  @Get('company/companies/:cid/billing') state(@Req() r: Request, @Param('cid') cid: string) {
    return this.billing.companyState(r.headers.cookie, cid);
  }
  @Get('company/companies/:cid/billing/entitlements') access(
    @Req() r: Request,
    @Param('cid') cid: string,
  ) {
    return this.billing.entitlements(r.headers.cookie, cid);
  }
  @Post('company/companies/:cid/billing/quotes') quote(
    @Req() r: Request,
    @Param('cid') cid: string,
    @Body() b: unknown,
  ) {
    this.write(r);
    return this.billing.quote(r.headers.cookie, cid, b);
  }
  @Post('company/companies/:cid/billing/quotes/:id/confirm') confirm(
    @Req() r: Request,
    @Param('cid') cid: string,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    this.write(r);
    return this.billing.confirm(r.headers.cookie, cid, id, b);
  }
  @Get('company/companies/:cid/billing/changes/:id') action(
    @Req() r: Request,
    @Param('cid') cid: string,
    @Param('id') id: string,
  ) {
    return this.billing.action(r.headers.cookie, cid, id);
  }
  @Post('company/companies/:cid/billing/refresh') refresh(
    @Req() r: Request,
    @Param('cid') cid: string,
  ) {
    this.write(r);
    return this.billing.refresh(r.headers.cookie, cid);
  }
  @Post('company/companies/:cid/billing/changes/:id/abandon')
  abandon(@Req() r: Request, @Param('cid') cid: string, @Param('id') id: string) {
    this.write(r);
    return this.billing.abandon(r.headers.cookie, cid, id);
  }
  @Post('company/companies/:cid/billing/portal') portal(
    @Req() r: Request,
    @Param('cid') cid: string,
  ) {
    this.write(r);
    return this.billing.portal(r.headers.cookie, cid);
  }
  @Post('company/companies/:cid/billing/undo-scheduled') undo(
    @Req() r: Request,
    @Param('cid') cid: string,
  ) {
    this.write(r);
    return this.billing.undoScheduled(r.headers.cookie, cid);
  }
  @Get('mobile/billing/entitlements') mobile(@Headers('authorization') h: string | undefined) {
    return this.billing.mobileEntitlements(h);
  }
  @Get('platform/billing') platform(
    @Req() r: Request,
    @Query('search') q?: string,
    @Query('noticeStatus') status?: string,
  ) {
    return this.billing.platformState(r.headers.cookie, q, status);
  }
  @Post('platform/billing/connection-check')
  connection(@Req() r: Request) {
    this.write(r, true);
    return this.billing.stripeConnection(r.headers.cookie);
  }
  @Post('platform/billing/companies/:cid/contract')
  contract(@Req() r: Request, @Param('cid') cid: string, @Body() b: unknown) {
    this.write(r, true);
    return this.billing.manageContract(r.headers.cookie, cid, b);
  }
  @Post('platform/billing/offers/:id/archive') archiveOffer(
    @Req() r: Request,
    @Param('id') id: string,
  ) {
    this.write(r, true);
    return this.billing.removeOffer(r.headers.cookie, id, false);
  }
  @Post('platform/billing/offers/:id/delete') deleteOffer(
    @Req() r: Request,
    @Param('id') id: string,
  ) {
    this.write(r, true);
    return this.billing.removeOffer(r.headers.cookie, id, true);
  }
  @Post('platform/billing/offers') offer(@Req() r: Request, @Body() b: unknown) {
    this.write(r, true);
    return this.billing.createOffer(r.headers.cookie, b);
  }
  @Post('company/companies/:cid/billing/notices') notice(
    @Req() r: Request,
    @Param('cid') cid: string,
    @Body() b: unknown,
  ) {
    this.write(r);
    return this.billing.submitNotice(r.headers.cookie, cid, b);
  }
  @Post('platform/billing/catalog') publish(@Req() r: Request, @Body() b: unknown) {
    this.write(r, true);
    return this.billing.publish(r.headers.cookie, b);
  }
  @Post('platform/billing/tasks/:id/retry') retry(@Req() r: Request, @Param('id') id: string) {
    this.write(r, true);
    return this.billing.retry(r.headers.cookie, id);
  }
  @Post('billing/stripe/webhook') webhook(@Req() r: RawBodyRequest<Request>) {
    return this.billing.webhook(r.rawBody, r.headers['stripe-signature'] as string | undefined);
  }
}
