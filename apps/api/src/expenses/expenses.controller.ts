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
  expenseCopyInputSchema,
  expenseInputSchema,
  type ExpenseCopyInput,
  type ExpenseInput,
  type ExpenseMonthResponse,
  type ExpenseResponse,
} from '@notamotors/shared';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth } from '../auth/current-auth.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { ExpensesService } from './expenses.service.js';

/** Despesas fixas da loja. Só o dono. */
@Controller('expenses')
export class ExpensesController {
  constructor(private readonly expenses: ExpensesService) {}

  @Get()
  list(
    @CurrentAuth() auth: AuthContext,
    @Query('month') month?: string,
  ): Promise<ExpenseMonthResponse> {
    return this.expenses.list(auth, month);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(expenseInputSchema)) body: ExpenseInput,
  ): Promise<ExpenseResponse> {
    return this.expenses.create(auth, body);
  }

  @Post('copy-previous-month')
  @HttpCode(HttpStatus.CREATED)
  copyPreviousMonth(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(expenseCopyInputSchema)) body: ExpenseCopyInput,
  ): Promise<ExpenseMonthResponse> {
    return this.expenses.copyPreviousMonth(auth, body);
  }

  @Put(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(expenseInputSchema)) body: ExpenseInput,
  ): Promise<ExpenseResponse> {
    return this.expenses.update(auth, id, body);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentAuth() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.expenses.remove(auth, id);
  }
}
