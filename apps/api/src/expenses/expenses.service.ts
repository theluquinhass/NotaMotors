import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  isMonth,
  moneyFromDecimal,
  moneyToDecimal,
  shiftMonth,
  type ExpenseCopyInput,
  type ExpenseInput,
  type ExpenseMonthResponse,
  type ExpenseResponse,
} from '@notamotors/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { AuthContext } from '../auth/auth-context.js';
import { requireOwner } from '../auth/require-owner.js';
import { isUuid } from '../common/uuid.js';
import type { Database } from '../db/client.js';
import { DATABASE } from '../db/database.module.js';
import { storeExpenses } from '../db/schema/index.js';
import { withTenant, type Tx } from '../db/tenant.js';

const NOT_FOUND = 'Despesa não encontrada';
const FUTURE_MONTH = 'O mês não pode ser no futuro';

/** Mês atual no Brasil ("AAAA-MM"), pelo relógio do banco. */
async function currentMonth(tx: Tx): Promise<string> {
  const { rows } = await tx.execute<{ month: string }>(
    sql`select to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM') as month`,
  );
  return rows[0]!.month;
}

function futureMonth(field: string): never {
  throw new UnprocessableEntityException({
    message: FUTURE_MONTH,
    fields: { [field]: [FUTURE_MONTH] },
  });
}

const firstDay = (month: string) => `${month}-01`;

function toResponse(row: typeof storeExpenses.$inferSelect): ExpenseResponse {
  return {
    id: row.id,
    category: row.category,
    description: row.description,
    amount: moneyFromDecimal(row.amount),
    month: row.referenceMonth.slice(0, 7),
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Despesas fixas da loja, por mês. Tudo só do dono (é dado de custo). */
@Injectable()
export class ExpensesService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Despesas de um mês (padrão: o mês atual), com o total. */
  list(auth: AuthContext, month: string | undefined): Promise<ExpenseMonthResponse> {
    requireOwner(auth, 'ver as despesas');
    if (month !== undefined && !isMonth(month)) throw new BadRequestException('Mês inválido');
    return withTenant(this.db, auth, async (tx) =>
      this.loadMonth(tx, auth, month ?? (await currentMonth(tx))),
    );
  }

  private async loadMonth(tx: Tx, auth: AuthContext, month: string): Promise<ExpenseMonthResponse> {
    const rows = await tx
      .select()
      .from(storeExpenses)
      .where(
        and(
          eq(storeExpenses.storeId, auth.storeId),
          eq(storeExpenses.referenceMonth, firstDay(month)),
        ),
      )
      .orderBy(asc(storeExpenses.category), asc(storeExpenses.createdAt), asc(storeExpenses.id));
    const items = rows.map(toResponse);
    return { month, items, total: items.reduce((sum, e) => sum + e.amount, 0) };
  }

  private values(input: ExpenseInput) {
    return {
      category: input.category,
      description: input.description,
      amount: moneyToDecimal(input.amount),
      referenceMonth: firstDay(input.month),
      notes: input.notes,
    };
  }

  create(auth: AuthContext, input: ExpenseInput): Promise<ExpenseResponse> {
    requireOwner(auth, 'lançar despesas');
    return withTenant(this.db, auth, async (tx) => {
      if (input.month > (await currentMonth(tx))) futureMonth('month');
      const [row] = await tx
        .insert(storeExpenses)
        .values({ ...this.values(input), storeId: auth.storeId, createdBy: auth.userId })
        .returning();
      return toResponse(row!);
    });
  }

  update(auth: AuthContext, id: string, input: ExpenseInput): Promise<ExpenseResponse> {
    requireOwner(auth, 'lançar despesas');
    if (!isUuid(id)) throw new NotFoundException(NOT_FOUND);
    return withTenant(this.db, auth, async (tx) => {
      if (input.month > (await currentMonth(tx))) futureMonth('month');
      const [row] = await tx
        .update(storeExpenses)
        .set(this.values(input))
        .where(and(eq(storeExpenses.storeId, auth.storeId), eq(storeExpenses.id, id)))
        .returning();
      if (!row) throw new NotFoundException(NOT_FOUND);
      return toResponse(row);
    });
  }

  async remove(auth: AuthContext, id: string): Promise<void> {
    requireOwner(auth, 'lançar despesas');
    if (!isUuid(id)) throw new NotFoundException(NOT_FOUND);
    await withTenant(this.db, auth, async (tx) => {
      const [row] = await tx
        .delete(storeExpenses)
        .where(and(eq(storeExpenses.storeId, auth.storeId), eq(storeExpenses.id, id)))
        .returning({ id: storeExpenses.id });
      if (!row) throw new NotFoundException(NOT_FOUND);
    });
  }

  /**
   * Copia as despesas do mês anterior para `month`, que precisa estar vazio. A trava por loja e
   * mês impede que dois cliques ao mesmo tempo copiem duas vezes.
   */
  copyPreviousMonth(auth: AuthContext, input: ExpenseCopyInput): Promise<ExpenseMonthResponse> {
    requireOwner(auth, 'lançar despesas');
    return withTenant(this.db, auth, async (tx) => {
      if (input.month > (await currentMonth(tx))) futureMonth('month');
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`${auth.storeId}:expenses:${input.month}`}, 0))`,
      );
      const target = firstDay(input.month);
      const [existing] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(storeExpenses)
        .where(
          and(eq(storeExpenses.storeId, auth.storeId), eq(storeExpenses.referenceMonth, target)),
        );
      if (existing!.n > 0) {
        throw new ConflictException('Este mês já tem despesas: a cópia só funciona num mês vazio');
      }
      const copied = await tx.execute(
        sql`insert into store_expenses
              (store_id, category, description, amount, reference_month, notes, created_by)
            select store_id, category, description, amount, ${target}::date, notes, ${auth.userId}::uuid
            from store_expenses
            where store_id = ${auth.storeId}::uuid
              and reference_month = ${firstDay(shiftMonth(input.month, -1))}::date`,
      );
      if (!copied.rowCount) {
        throw new UnprocessableEntityException('O mês anterior não tem despesas para copiar');
      }
      return this.loadMonth(tx, auth, input.month);
    });
  }
}
