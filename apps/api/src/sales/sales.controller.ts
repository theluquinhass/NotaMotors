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
  invoiceCorrectionInputSchema,
  issuanceCancelInputSchema,
  SALE_FILTERS,
  saleCancelInputSchema,
  saleCreateInputSchema,
  saleInvoiceInputSchema,
  saleUpdateInputSchema,
  type InvoiceCorrectionInput,
  type InvoiceCorrectionResponse,
  type IssuanceCancelInput,
  type SaleCancelInput,
  type SaleCreateInput,
  type SaleFilter,
  type SaleInvoiceInput,
  type SaleListResponse,
  type SaleIssuanceResponse,
  type SaleResponse,
  type SaleUpdateInput,
} from '@notamotors/shared';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth } from '../auth/current-auth.decorator.js';
import { requireOwner } from '../auth/require-owner.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { InvoiceIssuanceService } from '../invoices/invoice-issuance.service.js';
import { SalesService } from './sales.service.js';

const isSaleFilter = (v: string | undefined): v is SaleFilter =>
  (SALE_FILTERS as readonly string[]).includes(v ?? '');

/** Vendas. Dono e vendedor fazem rascunho e confirmam; cancelar confirmada é só do dono. */
@Controller('sales')
export class SalesController {
  constructor(
    private readonly sales: SalesService,
    private readonly issuances: InvoiceIssuanceService,
  ) {}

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

  /** Último pedido de nota da venda pelo NotaMotors (dono e vendedor veem). */
  @Get(':id/issuance')
  async issuance(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<{ issuance: SaleIssuanceResponse | null }> {
    return { issuance: await this.issuances.latest(auth, id) };
  }

  /**
   * Emite a NF-e da venda (só o dono). Pedir de novo usa a mesma referência: atualiza a
   * situação de uma nota em processamento e nunca cria uma segunda nota.
   */
  @Post(':id/issuance')
  @HttpCode(HttpStatus.OK)
  async issue(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<{ issuance: SaleIssuanceResponse }> {
    requireOwner(auth, 'emitir a nota fiscal');
    return { issuance: await this.issuances.request(auth, id) };
  }

  /** Cancela a NF-e autorizada da venda (só o dono). O prazo é decidido pela SEFAZ. */
  @Post(':id/issuance/cancel')
  @HttpCode(HttpStatus.OK)
  async cancelIssuance(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(issuanceCancelInputSchema)) body: IssuanceCancelInput,
  ): Promise<{ issuance: SaleIssuanceResponse }> {
    requireOwner(auth, 'cancelar a nota fiscal');
    return { issuance: await this.issuances.cancel(auth, id, body.reason) };
  }

  /** Cartas de correção da nota da venda (dono e vendedor veem). */
  @Get(':id/issuance/corrections')
  async corrections(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<{ corrections: InvoiceCorrectionResponse[] }> {
    return { corrections: await this.issuances.corrections(auth, id) };
  }

  /** Envia uma carta de correção da nota autorizada (só o dono). */
  @Post(':id/issuance/corrections')
  async correct(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(invoiceCorrectionInputSchema)) body: InvoiceCorrectionInput,
  ): Promise<{ correction: InvoiceCorrectionResponse }> {
    requireOwner(auth, 'enviar carta de correção');
    return { correction: await this.issuances.correct(auth, id, body.text) };
  }
}
