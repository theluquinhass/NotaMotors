import { sql } from 'drizzle-orm';
import {
  boolean,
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
import { bytea, id, timestamps } from './columns.js';
import {
  acquisitionKind,
  entryCheckKind,
  invoiceIssuer,
  preparationCostCategory,
  sellerFiscalType,
  sellerSignatureKind,
  stockStatus,
} from './enums.js';
import { parties } from './parties.js';
import { stores } from './stores.js';
import { users } from './users.js';
import { vehicles } from './vehicles.js';

/** Dinheiro: NUMERIC(14,2), lido como texto (nunca float). Converter com moneyFromDecimal. */
const money = (name: string) => numeric(name, { precision: 14, scale: 2 });

/**
 * Cada passagem de um veículo pelo estoque. O mesmo carro pode voltar (vendido e recebido
 * na troca), mas só pode ter uma entrada aberta (não vendida) por vez.
 */
export const stockEntries = pgTable(
  'stock_entries',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    vehicleId: uuid('vehicle_id').notNull(),
    status: stockStatus('status').notNull().default('available'),
    entryDate: date('entry_date').notNull(),
    entryKm: integer('entry_km').notNull(),
    askingPrice: money('asking_price'),
    reservedPartyId: uuid('reserved_party_id'),
    reservedUntil: date('reserved_until'),
    createdBy: uuid('created_by').references(() => users.id),
    ...timestamps,
  },
  (t) => [
    unique('stock_entries_store_id_uq').on(t.storeId, t.id),
    foreignKey({
      name: 'stock_entries_vehicle_fk',
      columns: [t.storeId, t.vehicleId],
      foreignColumns: [vehicles.storeId, vehicles.id],
    }),
    foreignKey({
      name: 'stock_entries_reserved_party_fk',
      columns: [t.storeId, t.reservedPartyId],
      foreignColumns: [parties.storeId, parties.id],
    }),
    uniqueIndex('stock_entries_open_vehicle_uq')
      .on(t.storeId, t.vehicleId)
      .where(sql`${t.status} <> 'sold'`),
    index('stock_entries_store_status_idx').on(t.storeId, t.status, t.entryDate),
    check('stock_entries_entry_km_ck', sql`${t.entryKm} >= 0`),
    check('stock_entries_asking_price_ck', sql`${t.askingPrice} > 0`),
    // Reserva só existe no status reservado, e reservado sempre tem para quem.
    check(
      'stock_entries_reservation_ck',
      sql`(${t.status} = 'reserved') = (${t.reservedPartyId} is not null)
        and (${t.reservedUntil} is null or ${t.status} = 'reserved')`,
    ),
  ],
);

/** Compra ou troca que trouxe o veículo para a entrada de estoque (uma por entrada). */
export const acquisitions = pgTable(
  'acquisitions',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    stockEntryId: uuid('stock_entry_id').notNull(),
    kind: acquisitionKind('kind').notNull(),
    sellerPartyId: uuid('seller_party_id').notNull(),
    // Cópia na data da compra: a pessoa pode mudar de regime depois.
    sellerFiscalType: sellerFiscalType('seller_fiscal_type').notNull(),
    acquiredOn: date('acquired_on').notNull(),
    amount: money('amount').notNull(),
    // Nota de entrada (o arquivo entra quando houver armazenamento S3).
    invoiceKey: char('invoice_key', { length: 44 }),
    invoiceNumber: text('invoice_number'),
    invoiceSeries: text('invoice_series'),
    invoiceIssuer: invoiceIssuer('invoice_issuer'),
    // Crédito presumido de IBS/CBS (2027+): nunca calculado sem regra validada por contador.
    presumedCreditAmount: money('presumed_credit_amount'),
    presumedCreditValidated: boolean('presumed_credit_validated').notNull().default(false),
    notes: text('notes'),
    // RENAVE (docs/renave.md): documento recebido na compra, usado no registro da venda.
    // O código de segurança libera a transferência: criptografado (SecretBox, contexto da
    // loja e da entrada), só o dono vê, nunca vai para log. Só números: conferido no Zod.
    crvNumber: text('crv_number'),
    crvSecurityCodeEncrypted: bytea('crv_security_code_encrypted'),
    sellerSignatureKind: sellerSignatureKind('seller_signature_kind'),
    // Firma reconhecida guarda só o dia (meia-noite no horário do Brasil).
    sellerSignedAt: timestamp('seller_signed_at', { withTimezone: true }),
    entryCheckKind: entryCheckKind('entry_check_kind'),
    entryCheckReference: text('entry_check_reference'),
    entryCheckOn: date('entry_check_on'),
    createdBy: uuid('created_by').references(() => users.id),
    ...timestamps,
  },
  (t) => [
    unique('acquisitions_store_id_uq').on(t.storeId, t.id),
    unique('acquisitions_store_stock_entry_uq').on(t.storeId, t.stockEntryId),
    foreignKey({
      name: 'acquisitions_stock_entry_fk',
      columns: [t.storeId, t.stockEntryId],
      foreignColumns: [stockEntries.storeId, stockEntries.id],
    }),
    foreignKey({
      name: 'acquisitions_seller_fk',
      columns: [t.storeId, t.sellerPartyId],
      foreignColumns: [parties.storeId, parties.id],
    }),
    index('acquisitions_store_seller_idx').on(t.storeId, t.sellerPartyId),
    check('acquisitions_amount_ck', sql`${t.amount} > 0`),
    check('acquisitions_invoice_key_ck', sql`${t.invoiceKey} ~ '^[0-9]{44}$'`),
    check('acquisitions_invoice_number_ck', sql`${t.invoiceNumber} ~ '^[0-9]{1,9}$'`),
    check('acquisitions_invoice_series_ck', sql`${t.invoiceSeries} ~ '^[0-9]{1,3}$'`),
    check(
      'acquisitions_presumed_credit_ck',
      sql`${t.presumedCreditAmount} is null or ${t.presumedCreditAmount} >= 0`,
    ),
    check('acquisitions_crv_number_ck', sql`${t.crvNumber} ~ '^[0-9]{1,20}$'`),
    check(
      'acquisitions_seller_signature_ck',
      sql`(${t.sellerSignatureKind} is null) = (${t.sellerSignedAt} is null)`,
    ),
    check(
      'acquisitions_entry_check_ck',
      sql`${t.entryCheckKind} is not null
        or (${t.entryCheckReference} is null and ${t.entryCheckOn} is null)`,
    ),
    check('acquisitions_entry_check_reference_ck', sql`length(${t.entryCheckReference}) <= 60`),
  ],
);

/** Histórico de status da entrada de estoque. Só cresce: a API não tem UPDATE nem DELETE. */
export const statusEvents = pgTable(
  'status_events',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    stockEntryId: uuid('stock_entry_id').notNull(),
    fromStatus: stockStatus('from_status'),
    toStatus: stockStatus('to_status').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
    note: text('note'),
    createdBy: uuid('created_by').references(() => users.id),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: 'status_events_stock_entry_fk',
      columns: [t.storeId, t.stockEntryId],
      foreignColumns: [stockEntries.storeId, stockEntries.id],
    }),
    index('status_events_entry_idx').on(t.storeId, t.stockEntryId, t.occurredAt),
  ],
);

/**
 * Custos de preparação de uma entrada de estoque (somam ao custo do veículo).
 * Editar e excluir só enquanto a entrada não foi vendida (regra na API).
 */
export const preparationCosts = pgTable(
  'preparation_costs',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    stockEntryId: uuid('stock_entry_id').notNull(),
    category: preparationCostCategory('category').notNull(),
    description: text('description').notNull(),
    amount: money('amount').notNull(),
    incurredOn: date('incurred_on').notNull(),
    supplierPartyId: uuid('supplier_party_id'),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => users.id),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: 'preparation_costs_stock_entry_fk',
      columns: [t.storeId, t.stockEntryId],
      foreignColumns: [stockEntries.storeId, stockEntries.id],
    }),
    foreignKey({
      name: 'preparation_costs_supplier_fk',
      columns: [t.storeId, t.supplierPartyId],
      foreignColumns: [parties.storeId, parties.id],
    }),
    index('preparation_costs_entry_idx').on(t.storeId, t.stockEntryId, t.incurredOn),
    check('preparation_costs_amount_ck', sql`${t.amount} > 0`),
  ],
);
