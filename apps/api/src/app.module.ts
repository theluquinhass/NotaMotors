import { Module } from '@nestjs/common';
import { CryptoModule } from './crypto/crypto.module.js';
import { AuthModule } from './auth/auth.module.js';
import { DatabaseModule } from './db/database.module.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { ExpensesModule } from './expenses/expenses.module.js';
import { InvoicesModule } from './invoices/invoices.module.js';
import { HealthController } from './health/health.controller.js';
import { PartiesModule } from './parties/parties.module.js';
import { SalesModule } from './sales/sales.module.js';
import { StockModule } from './stock/stock.module.js';
import { StoresModule } from './stores/stores.module.js';
import { TeamModule } from './team/team.module.js';
import { VehiclesModule } from './vehicles/vehicles.module.js';

@Module({
  imports: [
    DatabaseModule,
    CryptoModule,
    AuthModule,
    StoresModule,
    PartiesModule,
    VehiclesModule,
    StockModule,
    SalesModule,
    TeamModule,
    InvoicesModule,
    ExpensesModule,
    DashboardModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
