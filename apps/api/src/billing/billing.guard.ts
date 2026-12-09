import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { BillingService } from './billing.service.js';
import { billableModule } from '../../../../packages/module-catalog/pricing.mjs';
@Injectable()
export class BillingGuard implements CanActivate {
  constructor(private readonly billing: BillingService) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<Request>();
    const target = billableModule(req.path);
    if (!target) return true;
    if (
      await this.billing.allowed(
        req.headers.cookie,
        target.company,
        req.headers.authorization,
        target.module,
      )
    )
      return true;
    // Stopping an existing timer must remain possible after a license expires.
    if (target.mobile && req.path === '/v1/mobile/time' && req.method === 'GET') return true;
    if (
      target.mobile &&
      req.path === '/v1/mobile/time/actions' &&
      req.method === 'POST' &&
      ['end', 'pause_end', 'confirm_breaks'].includes(req.body?.kind)
    )
      return true;
    throw new ForbiddenException(
      'Diese App ist für Ihre Firma nicht freigeschaltet. Bitte an den Firmenadmin wenden.',
    );
  }
}
