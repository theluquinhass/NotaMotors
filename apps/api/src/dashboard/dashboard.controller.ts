import { Controller, Get, Query } from '@nestjs/common';
import {
  FINANCIAL_PERIODS,
  type FinancialPeriod,
  type FinancialSummaryResponse,
} from '@notamotors/shared';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth } from '../auth/current-auth.decorator.js';
import { FinancialService } from './financial.service.js';

const isPeriod = (v: string | undefined): v is FinancialPeriod =>
  (FINANCIAL_PERIODS as readonly string[]).includes(v ?? '');

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly financial: FinancialService) {}

  /** Resultados financeiros do período (padrão: este mês). Só o dono. */
  @Get('financial')
  financialSummary(
    @CurrentAuth() auth: AuthContext,
    @Query('period') period?: string,
  ): Promise<FinancialSummaryResponse> {
    return this.financial.summary(auth, isPeriod(period) ? period : 'month');
  }
}
