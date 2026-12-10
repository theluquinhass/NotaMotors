import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns.js';
import { correctionStatus } from './enums.js';
import { invoiceIssuances } from './invoice-issuances.js';
import { stores } from './stores.js';
import { users } from './users.js';

/**
 * Carta de correção (CC-e) enviada para uma NF-e autorizada. Uma linha por envio, aceito ou
 * recusado pela SEFAZ; só cresce (a API não tem UPDATE nem DELETE). Até 20 por nota e vale
 * a última autorizada (documentação da Focus NFe). A consulta da nota no provedor não mostra
 * as cartas: esta tabela é a única fonte da lista.
 */
export const invoiceCorrections = pgTable(
  'invoice_corrections',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    issuanceId: uuid('issuance_id').notNull(),
    text: text('text').notNull(),
    status: correctionStatus('status').notNull(),
    /** Número da carta na nota, devolvido pelo provedor quando autorizada. */
    sequence: integer('sequence'),
    sefazCode: text('sefaz_code'),
    sefazMessage: text('sefaz_message'),
    createdBy: uuid('created_by').references(() => users.id),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: 'invoice_corrections_issuance_fk',
      columns: [t.storeId, t.issuanceId],
      foreignColumns: [invoiceIssuances.storeId, invoiceIssuances.id],
    }),
    index('invoice_corrections_issuance_idx').on(t.storeId, t.issuanceId, t.createdAt),
    check('invoice_corrections_text_ck', sql`char_length(${t.text}) between 15 and 1000`),
    check(
      'invoice_corrections_sequence_ck',
      sql`${t.sequence} is null or ${t.sequence} between 1 and 20`,
    ),
  ],
);
