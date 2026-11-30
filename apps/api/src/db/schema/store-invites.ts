import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns.js';
import { membershipRole } from './enums.js';
import { stores } from './stores.js';
import { users } from './users.js';

/**
 * Convite para a equipe da loja. O token só existe no link; aqui fica o hash SHA-256.
 * Quem abre o link ainda não tem loja no contexto: a busca pelo hash é feita pela função
 * `app_invite_by_token` (SECURITY DEFINER), escrita à mão na migração.
 */
export const storeInvites = pgTable(
  'store_invites',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    email: text('email').notNull(),
    role: membershipRole('role').notNull(),
    tokenHash: text('token_hash').notNull().unique('store_invites_token_hash_uq'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    acceptedUserId: uuid('accepted_user_id').references(() => users.id),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id),
    ...timestamps,
  },
  (t) => [
    // Um convite pendente por e-mail na loja.
    uniqueIndex('store_invites_pending_email_uq')
      .on(t.storeId, t.email)
      .where(sql`${t.acceptedAt} is null and ${t.revokedAt} is null`),
    index('store_invites_store_idx').on(t.storeId, t.createdAt),
    check('store_invites_email_lower_ck', sql`${t.email} = lower(${t.email})`),
    check(
      'store_invites_accepted_ck',
      sql`(${t.acceptedAt} is null) = (${t.acceptedUserId} is null)`,
    ),
  ],
);
