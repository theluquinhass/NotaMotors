import { sql } from 'drizzle-orm';
import { check, date, index, numeric, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns.js';
import { expenseCategory } from './enums.js';
import { stores } from './stores.js';
import { users } from './users.js';

/**
 * Despesas fixas da loja (aluguel, salários...), por mês de competência: `reference_month` é
 * sempre o dia 1. Base do lucro líquido do painel. Só o dono vê e lança.
 */
export const storeExpenses = pgTable(
  'store_expenses',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    category: expenseCategory('category').notNull(),
    description: text('description').notNull(),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    referenceMonth: date('reference_month').notNull(),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => users.id),
    ...timestamps,
  },
  (t) => [
    unique('store_expenses_store_id_uq').on(t.storeId, t.id),
    index('store_expenses_store_month_idx').on(t.storeId, t.referenceMonth),
    check('store_expenses_amount_ck', sql`${t.amount} > 0`),
    check(
      'store_expenses_reference_month_ck',
      sql`${t.referenceMonth} = date_trunc('month', ${t.referenceMonth})::date`,
    ),
    check('store_expenses_description_ck', sql`length(${t.description}) between 1 and 160`),
  ],
);
