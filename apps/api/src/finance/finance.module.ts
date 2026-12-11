import { OperationsModule } from '../operations/operations.module.js';
import { PersonnelModule } from '../personnel/personnel.module.js';
import { TimeModule } from '../time/time.module.js';
import { FinanceOps } from './finance-ops.service.js';
import { FinancePayrollService } from './finance-payroll.service.js';
import { FinanceCashService } from './finance-cash.service.js';
import {
  PayrollController,
  CashController,
  MobilePayrollController,
  PayrollGuard,
} from './finance-operations.controller.js';
import { FinanceWorkflowService } from './finance-workflow.service.js';
import { FinanceExtractionService } from './finance-extraction.service.js';
import { Module } from '@nestjs/common';
import { CompanyModule } from '../company/company.module.js';
import {
  FinanceController,
  FinanceSupportController,
  FinanceWriteGuard,
} from './finance.controller.js';
import { FinanceService } from './finance.service.js';
@Module({
  imports: [CompanyModule, PersonnelModule, TimeModule, OperationsModule],
  providers: [
    FinanceOps,
    FinancePayrollService,
    FinanceCashService,
    PayrollGuard,
    FinanceService,
    FinanceWriteGuard,
    FinanceWorkflowService,
    FinanceExtractionService,
  ],
  controllers: [
    FinanceController,
    FinanceSupportController,
    PayrollController,
    CashController,
    MobilePayrollController,
  ],
})
export class FinanceModule {}
