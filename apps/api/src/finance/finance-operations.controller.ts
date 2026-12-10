import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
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
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { FinanceWriteGuard } from './finance.controller.js';
import { FinanceOps } from './finance-ops.service.js';
import { FinanceCashService } from './finance-cash.service.js';
import { FinancePayrollService } from './finance-payroll.service.js';
import { financeFileLimit } from './finance-domain.js';
import type { FinanceUpload } from './finance-files.js';
function jsonBody(body: unknown) {
  if (body && typeof body === 'object' && 'data' in body) {
    try {
      const raw = (body as { data: unknown }).data;
      if (typeof raw !== 'string' || raw.length > 60000) throw Error();
      return JSON.parse(raw) as unknown;
    } catch {
      throw new BadRequestException('Die Eingaben konnten nicht gelesen werden.');
    }
  }
  return body;
}
function download(r: Request, f: { original_name: string; media_type: string; content: Buffer }) {
  r.res?.setHeader('Cache-Control', 'no-store');
  r.res?.setHeader('X-Content-Type-Options', 'nosniff');
  return new StreamableFile(f.content, {
    type: f.media_type,
    disposition:
      "attachment; filename*=UTF-8''" +
      encodeURIComponent(f.original_name).replace(
        /[!'()*]/g,
        (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase(),
      ),
  });
}
@Injectable()
export class PayrollGuard implements CanActivate {
  constructor(private readonly ops: FinanceOps) {}
  async canActivate(ctx: ExecutionContext) {
    const r = ctx.switchToHttp().getRequest<Request>();
    await this.ops.authorize(r.headers.cookie, String(r.params.companyId ?? ''), true);
    return true;
  }
}
const upload = FileInterceptor('file', {
  limits: { fileSize: financeFileLimit, files: 1, fields: 3, parts: 4, fieldSize: 65536 },
});
@Controller('company/companies/:companyId/finance/payroll')
export class PayrollController {
  constructor(private readonly payroll: FinancePayrollService) {}
  @Get('periods') list(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Query() q: Record<string, unknown>,
  ) {
    return this.payroll.periods(r.headers.cookie, c, q);
  }
  @Post('periods')
  @UseGuards(FinanceWriteGuard, PayrollGuard)
  create(@Req() r: Request, @Param('companyId') c: string, @Body() b: unknown) {
    return this.payroll.create(r.headers.cookie, c, b, r.get('Idempotency-Key'));
  }
  @Get('periods/:id/print') print(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
  ) {
    r.res?.setHeader('Cache-Control', 'no-store');
    return this.payroll.print(r.headers.cookie, c, id);
  }
  @Get('periods/:id') detail(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
    @Query() q: Record<string, unknown>,
  ) {
    return this.payroll.detail(r.headers.cookie, c, id, q);
  }
  @Post('periods/:id/prepare')
  @UseGuards(FinanceWriteGuard, PayrollGuard)
  prepare(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    return this.payroll.prepare(r.headers.cookie, c, id, b, r.get('Idempotency-Key'));
  }
  @Patch('periods/:id/state')
  @UseGuards(FinanceWriteGuard, PayrollGuard)
  state(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    return this.payroll.state(r.headers.cookie, c, id, b, r.get('Idempotency-Key'));
  }
  @Get('periods/:id/employees/:employee') employee(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
    @Param('employee') e: string,
  ) {
    return this.payroll.entry(r.headers.cookie, c, id, e);
  }
  @Patch('periods/:id/employees/:employee')
  @UseGuards(FinanceWriteGuard, PayrollGuard)
  edit(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
    @Param('employee') e: string,
    @Body() b: unknown,
  ) {
    return this.payroll.edit(r.headers.cookie, c, id, e, b, r.get('Idempotency-Key'));
  }
  @Post('periods/:id/employees/:employee/documents')
  @UseGuards(FinanceWriteGuard, PayrollGuard)
  @UseInterceptors(upload)
  upload(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
    @Param('employee') e: string,
    @UploadedFile() f?: FinanceUpload,
  ) {
    return this.payroll.upload(r.headers.cookie, c, id, e, f, r.get('Idempotency-Key'));
  }
  @Patch('documents/:id/publication')
  @UseGuards(FinanceWriteGuard, PayrollGuard)
  publication(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    return this.payroll.documentState(r.headers.cookie, c, id, b, r.get('Idempotency-Key'));
  }
  @Get('documents/:id/content') async file(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
  ) {
    return download(r, await this.payroll.download(r.headers.cookie, c, id));
  }
  @Get('periods/:id/export') async export(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
  ) {
    return download(r, {
      original_name: 'Lohnvorbereitung.csv',
      media_type: 'text/csv; charset=utf-8',
      content: await this.payroll.export(r.headers.cookie, c, id),
    });
  }
}
@Controller('company/companies/:companyId/finance/cash')
export class CashController {
  constructor(private readonly cash: FinanceCashService) {}
  @Get('print') print(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Query() q: Record<string, unknown>,
  ) {
    r.res?.setHeader('Cache-Control', 'no-store');
    return this.cash.print(r.headers.cookie, c, q);
  }
  @Get('registers') registers(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Query() q: Record<string, unknown>,
  ) {
    return this.cash.registers(r.headers.cookie, c, q);
  }
  @Post('registers')
  @UseGuards(FinanceWriteGuard)
  create(@Req() r: Request, @Param('companyId') c: string, @Body() b: unknown) {
    return this.cash.register(r.headers.cookie, c, b, r.get('Idempotency-Key'));
  }
  @Patch('registers/:id')
  @UseGuards(FinanceWriteGuard)
  update(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    return this.cash.register(r.headers.cookie, c, b, r.get('Idempotency-Key'), id);
  }
  @Get('reports') list(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Query() q: Record<string, unknown>,
  ) {
    return this.cash.list(r.headers.cookie, c, q);
  }
  @Get('reports/:id') detail(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
  ) {
    return this.cash.detail(r.headers.cookie, c, id);
  }
  @Post('reports')
  @UseGuards(FinanceWriteGuard)
  @UseInterceptors(upload)
  createReport(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Body() b: unknown,
    @UploadedFile() f?: FinanceUpload,
  ) {
    return this.cash.save(r.headers.cookie, c, jsonBody(b), r.get('Idempotency-Key'), undefined, f);
  }
  @Patch('reports/:id')
  @UseGuards(FinanceWriteGuard)
  @UseInterceptors(upload)
  editReport(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
    @Body() b: unknown,
    @UploadedFile() f?: FinanceUpload,
  ) {
    return this.cash.save(r.headers.cookie, c, jsonBody(b), r.get('Idempotency-Key'), id, f);
  }
  @Post('import/preview')
  @UseGuards(FinanceWriteGuard)
  @UseInterceptors(upload)
  preview(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Body() b: { register_id?: string },
    @UploadedFile() f?: FinanceUpload,
  ) {
    return this.cash.preview(r.headers.cookie, c, b.register_id ?? '', f);
  }
  @Post('import')
  @UseGuards(FinanceWriteGuard)
  @UseInterceptors(upload)
  import(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Body() b: { register_id?: string; confirmed?: unknown },
    @UploadedFile() f?: FinanceUpload,
  ) {
    return this.cash.import(
      r.headers.cookie,
      c,
      b.register_id ?? '',
      f,
      r.get('Idempotency-Key'),
      b.confirmed,
    );
  }
  @Get('template') template(@Req() r: Request, @Param('companyId') c: string) {
    return this.cash.registers(r.headers.cookie, c, {}).then(() =>
      download(r, {
        original_name: 'Tagesumsatz-Vorlage.csv',
        media_type: 'text/csv; charset=utf-8',
        content: this.cash.template(),
      }),
    );
  }
  @Get('attachments/:id/content') async file(
    @Req() r: Request,
    @Param('companyId') c: string,
    @Param('id') id: string,
  ) {
    return download(r, await this.cash.download(r.headers.cookie, c, id));
  }
}
@Controller('mobile/payroll')
export class MobilePayrollController {
  constructor(private readonly payroll: FinancePayrollService) {}
  @Get() list(@Req() r: Request, @Query() q: Record<string, unknown>) {
    return this.payroll.mobileList(r.headers.authorization, q);
  }
  @Get(':id/content') async file(@Req() r: Request, @Param('id') id: string) {
    return download(r, await this.payroll.mobileDownload(r.headers.authorization, id));
  }
}
