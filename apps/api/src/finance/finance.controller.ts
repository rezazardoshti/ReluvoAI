import { PersonnelService } from '../personnel/personnel.service.js';
import { FinanceWorkflowService } from './finance-workflow.service.js';
import { FinanceExtractionService } from './finance-extraction.service.js';
import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  ForbiddenException,
  Get,
  Injectable,
  Param,
  Patch,
  Post,
  Query,
  Req,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { CompanyService } from '../company/company.service.js';
import { FinanceService } from './finance.service.js';
import { financeFileLimit } from './finance-domain.js';
import type { FinanceUpload } from './finance-files.js';
@Injectable()
export class FinanceWriteGuard implements CanActivate {
  constructor(
    private readonly finance: FinanceService,
    private readonly config: ConfigService,
    private readonly people: PersonnelService,
  ) {}
  async canActivate(context: ExecutionContext) {
    const r = context.switchToHttp().getRequest<Request>();
    if (r.headers.origin !== this.config.get('COMPANY_URL', 'http://127.0.0.1:5174'))
      throw new ForbiddenException('Ungültiger Ursprung der Anfrage.');
    this.people.limit('finance:' + (r.ip ?? 'unknown'), 240);
    await this.finance.authorize(r.headers.cookie, String(r.params.companyId ?? ''));
    return true;
  }
}
@Controller('company/companies/:companyId/finance')
export class FinanceController {
  constructor(
    private readonly finance: FinanceService,
    private readonly workflows: FinanceWorkflowService,
    private readonly extraction: FinanceExtractionService,
  ) {}
  @Post('tenders/inspect-pdf')
  @UseGuards(FinanceWriteGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: financeFileLimit, files: 1, fields: 0, parts: 2 },
    }),
  )
  inspectTenderPdf(@UploadedFile() file?: FinanceUpload) {
    return this.extraction.inspectTender(file);
  }
  @Get('tenders')
  listTenders(
    @Req() r: Request,
    @Param('companyId') company: string,
    @Query() q: Record<string, unknown>,
  ) {
    return this.finance.listTenders(r.headers.cookie, company, q);
  }
  @Get('tenders/:id')
  getTender(@Req() r: Request, @Param('companyId') company: string, @Param('id') id: string) {
    return this.finance.getTender(r.headers.cookie, company, id);
  }
  @Post('tenders')
  @UseGuards(FinanceWriteGuard)
  saveTender(@Req() r: Request, @Param('companyId') company: string, @Body() body: unknown) {
    return this.finance.saveTender(r.headers.cookie, company, body);
  }
  @Post('tenders/:id/invoice')
  @UseGuards(FinanceWriteGuard)
  billTender(
    @Req() r: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.finance.billTender(r.headers.cookie, company, id, body);
  }
  @Get('project-balances') projectBalances(@Req() r: Request, @Param('companyId') company: string) {
    return this.workflows.projectBalances(r.headers.cookie, company);
  }
  @Get('project-balances/:project') projectBalance(
    @Req() r: Request,
    @Param('companyId') company: string,
    @Param('project') project: string,
  ) {
    return this.workflows.projectBalances(r.headers.cookie, company, project);
  }
  @Get('profile') profile(@Req() r: Request, @Param('companyId') company: string) {
    return this.workflows.profile(r.headers.cookie, company);
  }
  @Get('contacts') contacts(
    @Req() r: Request,
    @Param('companyId') company: string,
    @Query() q: Record<string, unknown>,
  ) {
    return this.workflows.contacts(r.headers.cookie, company, q);
  }
  @Post('documents/:id/delete-draft')
  @UseGuards(FinanceWriteGuard)
  deleteDraft(
    @Req() r: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.finance.deleteDraft(r.headers.cookie, company, id, body);
  }
  @Post('documents/:id/finalize')
  @UseGuards(FinanceWriteGuard)
  finalize(
    @Req() r: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.workflows.finalize(r.headers.cookie, company, id, body, r.get('Idempotency-Key'));
  }
  @Post('documents/:id/payments')
  @UseGuards(FinanceWriteGuard)
  payment(
    @Req() r: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.workflows.payment(r.headers.cookie, company, id, body, r.get('Idempotency-Key'));
  }
  @Post('documents/:id/payments/:paymentId/reverse')
  @UseGuards(FinanceWriteGuard)
  reverse(
    @Req() r: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
    @Param('paymentId') payment: string,
    @Body() body: unknown,
  ) {
    return this.workflows.reverse(
      r.headers.cookie,
      company,
      id,
      payment,
      body,
      r.get('Idempotency-Key'),
    );
  }
  @Post('attachments/:id/extraction')
  @UseGuards(FinanceWriteGuard)
  extract(@Req() r: Request, @Param('companyId') company: string, @Param('id') id: string) {
    return this.extraction.start(r.headers.cookie, company, id, r.get('Idempotency-Key'));
  }
  @Get('extractions/:id') result(
    @Req() r: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
  ) {
    return this.extraction.get(r.headers.cookie, company, id);
  }
  @Post('extractions/:id/accept')
  @UseGuards(FinanceWriteGuard)
  accept(
    @Req() r: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.extraction.accept(r.headers.cookie, company, id, body);
  }
  @Get('documents') list(
    @Req() r: Request,
    @Param('companyId') company: string,
    @Query() q: Record<string, unknown>,
  ) {
    return this.finance.list(r.headers.cookie, company, q);
  }
  @Get('documents/:id') detail(
    @Req() r: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
  ) {
    return this.finance.detail(r.headers.cookie, company, id);
  }
  @Post('documents')
  @UseGuards(FinanceWriteGuard)
  create(@Req() r: Request, @Param('companyId') company: string, @Body() body: unknown) {
    return this.finance.create(r.headers.cookie, company, body, r.get('Idempotency-Key'));
  }
  @Patch('documents/:id')
  @UseGuards(FinanceWriteGuard)
  update(
    @Req() r: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.finance.update(r.headers.cookie, company, id, body);
  }
  @Post('documents/:id/attachments')
  @UseGuards(FinanceWriteGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: financeFileLimit, files: 1, fields: 1, parts: 2, fieldSize: 100 },
    }),
  )
  upload(
    @Req() r: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
    @Body() body: { version?: unknown },
    @UploadedFile() file?: FinanceUpload,
  ) {
    return this.finance.upload(
      r.headers.cookie,
      company,
      id,
      file,
      r.get('Idempotency-Key'),
      body.version,
    );
  }
  @Get('attachments/:id/content')
  async download(@Req() r: Request, @Param('companyId') company: string, @Param('id') id: string) {
    const f = await this.finance.download(r.headers.cookie, company, id);
    r.res?.setHeader('Cache-Control', 'no-store');
    r.res?.setHeader('X-Content-Type-Options', 'nosniff');
    const name = encodeURIComponent(f.original_name).replace(
      /[!'()*]/g,
      (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase(),
    );
    return new StreamableFile(f.content, {
      type: f.media_type,
      disposition: "attachment; filename*=UTF-8''" + name,
    });
  }
}
@Controller('platform/companies/:companyId/finance')
export class FinanceSupportController {
  constructor(private readonly finance: FinanceService) {}
  @Get('support') support(@Req() r: Request, @Param('companyId') company: string) {
    return this.finance.support(r.headers.cookie, company);
  }
}
