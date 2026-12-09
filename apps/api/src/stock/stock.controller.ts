import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  preparationCostInputSchema,
  renaveDocumentsInputSchema,
  STOCK_FILTERS,
  stockPurchaseInputSchema,
  stockReleaseInputSchema,
  stockReserveInputSchema,
  type PreparationCostInput,
  type RenaveDocumentsInput,
  type StockEntryDetailResponse,
  type StockFilter,
  type StockListResponse,
  type StockPurchaseInput,
  type StockReleaseInput,
  type StockReserveInput,
} from '@notamotors/shared';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth } from '../auth/current-auth.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { StockService } from './stock.service.js';

const isStockFilter = (v: string | undefined): v is StockFilter =>
  (STOCK_FILTERS as readonly string[]).includes(v ?? '');

/** Estoque. Dono e vendedor podem dar entrada e consultar. */
@Controller('stock')
export class StockController {
  constructor(private readonly stock: StockService) {}

  @Get()
  list(
    @CurrentAuth() auth: AuthContext,
    @Query('status') status?: string,
    @Query('q') q?: string,
    @Query('page') page?: string,
  ): Promise<StockListResponse> {
    const n = Number.parseInt(page ?? '1', 10);
    return this.stock.list(
      auth,
      isStockFilter(status) ? status : 'open',
      (q ?? '').slice(0, 100),
      Number.isFinite(n) && n > 0 ? n : 1,
    );
  }

  @Get(':id')
  get(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<StockEntryDetailResponse> {
    return this.stock.get(auth, id);
  }

  @Post('purchases')
  @HttpCode(HttpStatus.CREATED)
  purchase(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(stockPurchaseInputSchema)) body: StockPurchaseInput,
  ): Promise<StockEntryDetailResponse> {
    return this.stock.purchase(auth, body);
  }

  @Post(':id/reserve')
  @HttpCode(HttpStatus.OK)
  reserve(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(stockReserveInputSchema)) body: StockReserveInput,
  ): Promise<StockEntryDetailResponse> {
    return this.stock.reserve(auth, id, body);
  }

  @Post(':id/release')
  @HttpCode(HttpStatus.OK)
  release(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(stockReleaseInputSchema)) body: StockReleaseInput,
  ): Promise<StockEntryDetailResponse> {
    return this.stock.release(auth, id, body);
  }

  @Put(':id/documents')
  updateDocuments(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(renaveDocumentsInputSchema)) body: RenaveDocumentsInput,
  ): Promise<StockEntryDetailResponse> {
    return this.stock.updateDocuments(auth, id, body);
  }

  @Post(':id/costs')
  @HttpCode(HttpStatus.CREATED)
  addCost(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(preparationCostInputSchema)) body: PreparationCostInput,
  ): Promise<StockEntryDetailResponse> {
    return this.stock.addCost(auth, id, body);
  }

  @Put(':id/costs/:costId')
  updateCost(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Param('costId') costId: string,
    @Body(new ZodValidationPipe(preparationCostInputSchema)) body: PreparationCostInput,
  ): Promise<StockEntryDetailResponse> {
    return this.stock.updateCost(auth, id, costId, body);
  }

  @Delete(':id/costs/:costId')
  removeCost(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Param('costId') costId: string,
  ): Promise<StockEntryDetailResponse> {
    return this.stock.removeCost(auth, id, costId);
  }
}
