import { sql } from 'drizzle-orm';
import {
  char,
  check,
  foreignKey,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns.js';
import { fiscalEnvironment, fiscalProvider, issuanceStatus } from './enums.js';
import { sales } from './sales.js';
import { stores } from './stores.js';
import { users } from './users.js';

/**
 * Pedido de NF-e de uma venda. A `reference` é a nossa referência enviada ao provedor:
 * reenviar a mesma referência nunca cria outra nota. No máximo um pedido em andamento
 * ou autorizado por venda; depois de rejeição ou falha, um novo pedido (nova referência).
 */
export const invoiceIssuances = pgTable(
  'invoice_issuances',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    saleId: uuid('sale_id').notNull(),
    reference: text('reference').notNull().unique('invoice_issuances_reference_uq'),
    provider: fiscalProvider('provider').notNull(),
    environment: fiscalEnvironment('environment').notNull(),
    status: issuanceStatus('status').notNull().default('requested'),
    accessKey: char('access_key', { length: 44 }),
    number: text('number'),
    series: text('series'),
    sefazCode: text('sefaz_code'),
    sefazMessage: text('sefaz_message'),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
    authorizedAt: timestamp('authorized_at', { withTimezone: true }),
    // Cancelamento (evento na SEFAZ): a nota continua com chave, número e série.
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelReason: text('cancel_reason'),
    cancelSefazCode: text('cancel_sefaz_code'),
    cancelSefazMessage: text('cancel_sefaz_message'),
    createdBy: uuid('created_by').references(() => users.id),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: 'invoice_issuances_sale_fk',
      columns: [t.storeId, t.saleId],
      foreignColumns: [sales.storeId, sales.id],
    }),
    // Para as tabelas filhas (cartas de correção) apontarem com FK composta, como no resto.
    unique('invoice_issuances_store_id_uq').on(t.storeId, t.id),
    uniqueIndex('invoice_issuances_active_sale_uq')
      .on(t.storeId, t.saleId)
      .where(sql`${t.status} in ('requested', 'processing', 'authorized')`),
    index('invoice_issuances_store_sale_idx').on(t.storeId, t.saleId, t.requestedAt),
    check('invoice_issuances_access_key_ck', sql`${t.accessKey} ~ '^[0-9]{44}$'`),
    // Autorizada ou cancelada (depois de autorizada): tem chave e data de autorização.
    check(
      'invoice_issuances_authorized_ck',
      sql`(${t.status} in ('authorized', 'cancelled')) = (${t.accessKey} is not null and ${t.authorizedAt} is not null)`,
    ),
    check(
      'invoice_issuances_cancelled_ck',
      sql`(${t.status} = 'cancelled') = (${t.cancelledAt} is not null and ${t.cancelReason} is not null)`,
    ),
  ],
);
