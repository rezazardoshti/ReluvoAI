import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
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
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { PersonnelService } from '../../personnel/personnel.service.js';
import {
  documentLimit,
  DocumentsService,
  type Access,
  type IncomingDocument,
} from './documents.service.js';

const upload = FileInterceptor('file', {
  limits: { files: 1, fields: 4, parts: 6, fileSize: documentLimit + 1, fieldSize: 4096 },
});
const companyAccess = (req: Request, company: string): Access => ({
  role: 'company',
  company,
  cookie: req.headers.cookie,
});
const platformAccess = (req: Request, company: string): Access => ({
  role: 'platform',
  company,
  cookie: req.headers.cookie,
});
const mobileAccess = (token?: string): Access => ({ role: 'employee', token });
function writeOrigin(config: ConfigService, req: Request, role: 'company' | 'platform') {
  const origin =
    role === 'company'
      ? config.get('COMPANY_URL', 'http://127.0.0.1:5174')
      : config.get('PLATFORM_URL', 'http://127.0.0.1:5173');
  if (req.headers.origin !== origin)
    throw new ForbiddenException('Ungültiger Ursprung der Anfrage.');
}

@Injectable()
export class DocumentUploadGuard implements CanActivate {
  constructor(
    private readonly documents: DocumentsService,
    private readonly config: ConfigService,
  ) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<Request>();
    const company = req.params.companyId;
    const web = typeof company === 'string';
    if (web) writeOrigin(this.config, req, 'company');
    await this.documents.authorizeUpload(
      web ? companyAccess(req, company) : mobileAccess(req.headers.authorization),
      req.ip ?? 'unknown',
    );
    return true;
  }
}

function attachment(file: Awaited<ReturnType<DocumentsService['download']>>) {
  const name = encodeURIComponent(file.original_filename).replace(
    /[!'()*]/g,
    (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase(),
  );
  return new StreamableFile(file.file_data, {
    type: file.media_type,
    disposition: "attachment; filename*=UTF-8''" + name,
    length: file.file_data.length,
  });
}

@Controller('company/companies/:companyId/documents')
export class CompanyDocumentsController {
  constructor(
    private readonly docs: DocumentsService,
    private readonly config: ConfigService,
    private readonly people: PersonnelService,
  ) {}
  @Get() list(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.docs.list(companyAccess(req, company), query);
  }
  @Get('recipients') recipients(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Query('q') q: unknown,
  ) {
    return this.docs.recipients(companyAccess(req, company), q);
  }
  @Post()
  @UseGuards(DocumentUploadGuard)
  @UseInterceptors(upload)
  send(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Body() body: unknown,
    @UploadedFile() file?: IncomingDocument,
  ) {
    return this.docs.send(companyAccess(req, company), body, file);
  }
  @Get(':id/file') async file(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
  ) {
    return attachment(await this.docs.download(companyAccess(req, company), id));
  }
  @Delete(':id/mailbox')
  deleteFromMailbox(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    writeOrigin(this.config, req, 'company');
    return this.docs.deleteFromMailbox(companyAccess(req, company), id, body);
  }
  @Patch(':id/archive') archive(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    writeOrigin(this.config, req, 'company');
    this.people.limit('documents-archive:' + req.ip, 80);
    return this.docs.archive(companyAccess(req, company), id, body);
  }
}

@Controller('mobile/documents')
export class MobileDocumentsController {
  constructor(private readonly docs: DocumentsService) {}
  @Get() list(
    @Headers('authorization') token: string | undefined,
    @Query() query: Record<string, unknown>,
  ) {
    return this.docs.list(mobileAccess(token), query);
  }
  @Post()
  @UseGuards(DocumentUploadGuard)
  @UseInterceptors(upload)
  send(
    @Headers('authorization') token: string | undefined,
    @Body() body: unknown,
    @UploadedFile() file?: IncomingDocument,
  ) {
    return this.docs.send(mobileAccess(token), body, file);
  }
  @Delete(':id/mailbox')
  deleteFromMailbox(
    @Headers('authorization') token: string | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.docs.deleteFromMailbox(mobileAccess(token), id, body);
  }
  @Patch(':id/archive')
  archive(
    @Headers('authorization') token: string | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.docs.archive(mobileAccess(token), id, body);
  }
  @Get(':id/file') async file(
    @Headers('authorization') token: string | undefined,
    @Param('id') id: string,
  ) {
    return attachment(await this.docs.download(mobileAccess(token), id));
  }
}

@Controller('platform/companies/:companyId/documents')
export class PlatformDocumentsController {
  constructor(
    private readonly docs: DocumentsService,
    private readonly config: ConfigService,
    private readonly people: PersonnelService,
  ) {}
  @Get() list(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.docs.list(platformAccess(req, company), query);
  }
  @Delete(':id') remove(
    @Req() req: Request,
    @Param('companyId') company: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    writeOrigin(this.config, req, 'platform');
    this.people.limit('documents-purge:' + req.ip, 10);
    return this.docs.remove(platformAccess(req, company), id, body);
  }
}
