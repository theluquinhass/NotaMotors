import { Module } from '@nestjs/common';
import { InvoicesModule } from '../invoices/invoices.module.js';
import { SalesController } from './sales.controller.js';
import { SalesService } from './sales.service.js';

@Module({ imports: [InvoicesModule], controllers: [SalesController], providers: [SalesService] })
export class SalesModule {}
