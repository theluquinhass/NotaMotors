import { sql } from 'drizzle-orm';
import {
  char,
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns.js';
import { paymentMethod, saleStatus } from './enums.js';
import { memberships } from './memberships.js';
import { parties } from './parties.js';
import { acquisitions, stockEntries } from './stock.js';
import { stores } from './stores.js';
import { users } from './users.js';
import { vehicles } from './vehicles.js';

const money = (name: string) => numeric(name, { precision: 14, scale: 2 });

/**
 * Venda de uma entrada de estoque. Rascunho não muda o estoque; confirmar marca a entrada
 * como vendida. No máximo uma venda em aberto (rascunho ou confirmada) por entrada.
 */
export const sales = pgTable(
  'sales',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    stockEntryId: uuid('stock_entry_id').notNull(),
    buyerPartyId: uuid('buyer_party_id').notNull(),
    // Quem vendeu na loja; a FK para memberships garante que é da loja.
    salespersonUserId: uuid('salesperson_user_id').notNull(),
    status: saleStatus('status').notNull().default('draft'),
    soldOn: date('sold_on').notNull(),
    price: money('price').notNull(),
    // Nota emitida fora do sistema até o marco 2.
    externalInvoiceKey: char('external_invoice_key', { length: 44 }),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelReason: text('cancel_reason'),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => users.id),
    ...timestamps,
  },
  (t) => [
    unique('sales_store_id_uq').on(t.storeId, t.id),
    foreignKey({
      name: 'sales_stock_entry_fk',
      columns: [t.storeId, t.stockEntryId],
      foreignColumns: [stockEntries.storeId, stockEntries.id],
    }),
    foreignKey({
      name: 'sales_buyer_fk',
      columns: [t.storeId, t.buyerPartyId],
      foreignColumns: [parties.storeId, parties.id],
    }),
    foreignKey({
      name: 'sales_salesperson_fk',
      columns: [t.storeId, t.salespersonUserId],
      foreignColumns: [memberships.storeId, memberships.userId],
    }),
    uniqueIndex('sales_open_stock_entry_uq')
      .on(t.storeId, t.stockEntryId)
      .where(sql`${t.status} <> 'cancelled'`),
    index('sales_store_status_idx').on(t.storeId, t.status, t.soldOn),
    index('sales_store_buyer_idx').on(t.storeId, t.buyerPartyId),
    check('sales_price_ck', sql`${t.price} > 0`),
    check('sales_invoice_key_ck', sql`${t.externalInvoiceKey} ~ '^[0-9]{44}$'`),
    check(
      'sales_confirmed_at_ck',
      sql`${t.status} = 'draft' or ${t.confirmedAt} is not null or ${t.status} = 'cancelled'`,
    ),
    check('sales_cancelled_ck', sql`(${t.status} = 'cancelled') = (${t.cancelledAt} is not null)`),
  ],
);

/** Formas de pagamento da venda. Troca aponta para o veículo recebido e, após confirmar, para a compra criada. */
export const salePayments = pgTable(
  'sale_payments',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    saleId: uuid('sale_id').notNull(),
    method: paymentMethod('method').notNull(),
    amount: money('amount').notNull(),
    tradeInVehicleId: uuid('trade_in_vehicle_id'),
    tradeInKm: integer('trade_in_km'),
    tradeInAcquisitionId: uuid('trade_in_acquisition_id'),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => users.id),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: 'sale_payments_sale_fk',
      columns: [t.storeId, t.saleId],
      foreignColumns: [sales.storeId, sales.id],
    }),
    foreignKey({
      name: 'sale_payments_trade_in_vehicle_fk',
      columns: [t.storeId, t.tradeInVehicleId],
      foreignColumns: [vehicles.storeId, vehicles.id],
    }),
    foreignKey({
      name: 'sale_payments_trade_in_acquisition_fk',
      columns: [t.storeId, t.tradeInAcquisitionId],
      foreignColumns: [acquisitions.storeId, acquisitions.id],
    }),
    index('sale_payments_sale_idx').on(t.storeId, t.saleId),
    check('sale_payments_amount_ck', sql`${t.amount} > 0`),
    // Troca sempre tem veículo e km; as outras formas, nunca.
    check(
      'sale_payments_trade_in_ck',
      sql`(${t.method} = 'trade_in') = (${t.tradeInVehicleId} is not null)
        and (${t.method} = 'trade_in') = (${t.tradeInKm} is not null)
        and (${t.tradeInAcquisitionId} is null or ${t.method} = 'trade_in')`,
    ),
    check('sale_payments_trade_in_km_ck', sql`${t.tradeInKm} >= 0`),
  ],
);
