import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  SALE_FILTERS,
  saleCancelInputSchema,
  saleCreateInputSchema,
  saleInvoiceInputSchema,
  saleUpdateInputSchema,
  type SaleCancelInput,
  type SaleCreateInput,
  type SaleFilter,
  type SaleInvoiceInput,
  type SaleListResponse,
  type SaleResponse,
  type SaleUpdateInput,
} from '@notamotors/shared';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth } from '../auth/current-auth.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { SalesService } from './sales.service.js';

const isSaleFilter = (v: string | undefined): v is SaleFilter =>
  (SALE_FILTERS as readonly string[]).includes(v ?? '');

/** Vendas. Dono e vendedor fazem rascunho e confirmam; cancelar confirmada é só do dono. */
@Controller('sales')
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @Get()
  list(
    @CurrentAuth() auth: AuthContext,
    @Query('status') status?: string,
    @Query('q') q?: string,
    @Query('page') page?: string,
  ): Promise<SaleListResponse> {
    const n = Number.parseInt(page ?? '1', 10);
    return this.sales.list(
      auth,
      isSaleFilter(status) ? status : 'open',
      (q ?? '').slice(0, 100),
      Number.isFinite(n) && n > 0 ? n : 1,
    );
  }

  @Get(':id')
  get(@CurrentAuth() auth: AuthContext, @Param('id') id: string): Promise<SaleResponse> {
    return this.sales.get(auth, id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(saleCreateInputSchema)) body: SaleCreateInput,
  ): Promise<SaleResponse> {
    return this.sales.create(auth, body);
  }

  @Put(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(saleUpdateInputSchema)) body: SaleUpdateInput,
  ): Promise<SaleResponse> {
    return this.sales.update(auth, id, body);
  }

  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  confirm(@CurrentAuth() auth: AuthContext, @Param('id') id: string): Promise<SaleResponse> {
    return this.sales.confirm(auth, id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(saleCancelInputSchema)) body: SaleCancelInput,
  ): Promise<SaleResponse> {
    return this.sales.cancel(auth, id, body);
  }

  @Put(':id/invoice')
  setInvoice(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(saleInvoiceInputSchema)) body: SaleInvoiceInput,
  ): Promise<SaleResponse> {
    return this.sales.setInvoice(auth, id, body);
  }
}
