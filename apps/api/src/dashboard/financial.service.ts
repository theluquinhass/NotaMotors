import { Inject, Injectable } from '@nestjs/common';
import {
  moneyFromDecimal,
  type FinancialPeriod,
  type FinancialSummaryResponse,
} from '@notamotors/shared';
import { sql, type SQL } from 'drizzle-orm';
import type { AuthContext } from '../auth/auth-context.js';
import { requireOwner } from '../auth/require-owner.js';
import type { Database } from '../db/client.js';
import { DATABASE } from '../db/database.module.js';
import { withTenant, type Tx } from '../db/tenant.js';

/** Hoje no Brasil, pelo relógio do banco (nunca do navegador). */
const TODAY = sql`(now() at time zone 'America/Sao_Paulo')::date`;

/** Início e fim (inclusive) de cada período, calculados no banco. */
const PERIOD_BOUNDS: Record<FinancialPeriod, { from: SQL; to: SQL }> = {
  month: { from: sql`date_trunc('month', ${TODAY})::date`, to: TODAY },
  last_month: {
    from: sql`(date_trunc('month', ${TODAY}) - interval '1 month')::date`,
    to: sql`(date_trunc('month', ${TODAY}) - interval '1 day')::date`,
  },
  last_90_days: { from: sql`(${TODAY} - 89)`, to: TODAY },
  year: { from: sql`date_trunc('year', ${TODAY})::date`, to: TODAY },
};

/**
 * Custo de um veículo vendido = compra + custos de preparação da mesma entrada de estoque.
 * Tudo em NUMERIC no banco; vira centavos só na saída (moneyFromDecimal).
 */
const ENTRY_COST = (entryRef: SQL, storeRef: SQL) => sql`(
  coalesce((select a.amount from acquisitions a
    where a.store_id = ${storeRef} and a.stock_entry_id = ${entryRef}), 0)
  + coalesce((select sum(pc.amount) from preparation_costs pc
    where pc.store_id = ${storeRef} and pc.stock_entry_id = ${entryRef}), 0)
)`;

const money = (v: string | null) => moneyFromDecimal(v ?? '0');

@Injectable()
export class FinancialService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Resultados da loja. Só o dono vê (o vendedor não vê custos nem margem). */
  summary(auth: AuthContext, period: FinancialPeriod): Promise<FinancialSummaryResponse> {
    requireOwner(auth, 'ver os resultados financeiros');
    return withTenant(this.db, auth, async (tx) => {
      const { from, to } = PERIOD_BOUNDS[period];
      const [bounds] = await rows<{ from: string; to: string }>(
        tx,
        sql`select to_char(${from}, 'YYYY-MM-DD') as "from", to_char(${to}, 'YYYY-MM-DD') as "to"`,
      );
      const store = sql`${auth.storeId}::uuid`;

      const [sales] = await rows<{ count: number; revenue: string; cost: string }>(
        tx,
        sql`select count(*)::int as count,
              coalesce(sum(s.price), 0)::text as revenue,
              coalesce(sum(${ENTRY_COST(sql`s.stock_entry_id`, sql`s.store_id`)}), 0)::text as cost
            from sales s
            where s.store_id = ${store} and s.status = 'confirmed'
              and s.sold_on between ${from} and ${to}`,
      );

      const [purchases] = await rows<{ count: number; amount: string }>(
        tx,
        sql`select count(*)::int as count, coalesce(sum(a.amount), 0)::text as amount
            from acquisitions a
            where a.store_id = ${store} and a.acquired_on between ${from} and ${to}`,
      );

      const [prep] = await rows<{ amount: string }>(
        tx,
        sql`select coalesce(sum(pc.amount), 0)::text as amount
            from preparation_costs pc
            where pc.store_id = ${store} and pc.incurred_on between ${from} and ${to}`,
      );

      // Despesas são por mês: contam os meses que começam dentro do período.
      const [expenses] = await rows<{ amount: string }>(
        tx,
        sql`select coalesce(sum(x.amount), 0)::text as amount
            from store_expenses x
            where x.store_id = ${store} and x.reference_month between ${from} and ${to}`,
      );

      const [stock] = await rows<{
        count: number;
        capital: string;
        priced: number;
        potential: string;
      }>(
        tx,
        sql`with open_entries as (
              select e.asking_price, ${ENTRY_COST(sql`e.id`, sql`e.store_id`)} as cost
              from stock_entries e
              where e.store_id = ${store} and e.status <> 'sold'
            )
            select count(*)::int as count,
              coalesce(sum(cost), 0)::text as capital,
              count(asking_price)::int as priced,
              coalesce(sum(asking_price - cost) filter (where asking_price is not null), 0)::text
                as potential
            from open_entries`,
      );

      const monthly = await rows<{
        month: string;
        revenue: string;
        profit: string;
        expenses: string;
      }>(
        tx,
        sql`with months as (
              select generate_series(
                date_trunc('month', ${TODAY}) - interval '5 months',
                date_trunc('month', ${TODAY}),
                interval '1 month'
              )::date as month
            )
            select to_char(m.month, 'YYYY-MM') as month,
              coalesce(sum(s.price), 0)::text as revenue,
              coalesce(sum(s.price - ${ENTRY_COST(sql`s.stock_entry_id`, sql`s.store_id`)}), 0)::text
                as profit,
              coalesce((select sum(x.amount) from store_expenses x
                where x.store_id = ${store} and x.reference_month = m.month), 0)::text as expenses
            from months m
            left join sales s
              on s.store_id = ${store} and s.status = 'confirmed'
              and date_trunc('month', s.sold_on)::date = m.month
            group by m.month
            order by m.month`,
      );

      const revenue = money(sales!.revenue);
      const cost = money(sales!.cost);
      const expenseTotal = money(expenses!.amount);
      return {
        period: { key: period, from: bounds!.from, to: bounds!.to },
        sales: {
          count: sales!.count,
          revenue,
          cost,
          grossProfit: revenue - cost,
          // Média em centavos inteiros (arredondada), nunca float de dinheiro.
          averageTicket: sales!.count ? Math.round(revenue / sales!.count) : null,
        },
        purchases: { count: purchases!.count, amount: money(purchases!.amount) },
        preparationCosts: money(prep!.amount),
        expenses: expenseTotal,
        netProfit: revenue - cost - expenseTotal,
        stock: {
          count: stock!.count,
          capital: money(stock!.capital),
          pricedCount: stock!.priced,
          potentialProfit: money(stock!.potential),
        },
        monthly: monthly.map((m) => ({
          month: m.month,
          revenue: money(m.revenue),
          grossProfit: money(m.profit),
          expenses: money(m.expenses),
          netProfit: money(m.profit) - money(m.expenses),
        })),
      };
    });
  }
}

async function rows<T extends Record<string, unknown>>(tx: Tx, query: SQL): Promise<T[]> {
  return (await tx.execute(query)).rows as T[];
}
