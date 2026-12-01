import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller.js';
import { FinancialService } from './financial.service.js';

@Module({ controllers: [DashboardController], providers: [FinancialService] })
export class DashboardModule {}
