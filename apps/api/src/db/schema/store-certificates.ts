import { sql } from 'drizzle-orm';
import {
  check,
  customType,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns.js';
import { stores } from './stores.js';
import { users } from './users.js';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

/**
 * Certificado digital A1 (e-CNPJ) da loja. O arquivo .pfx e a senha ficam criptografados
 * (AES-256-GCM, chave em CERTIFICATE_ENCRYPTION_KEY, fora do banco); o resto é legível
 * para a tela. Um certificado ativo por loja: o envio de outro desativa o anterior e apaga
 * o arquivo e a senha dele, guardando só os dados legíveis como histórico.
 */
export const storeCertificates = pgTable(
  'store_certificates',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    holderName: text('holder_name').notNull(),
    cnpj: text('cnpj').notNull(),
    serialNumber: text('serial_number').notNull(),
    fingerprintSha256: text('fingerprint_sha256').notNull(),
    validFrom: timestamp('valid_from', { withTimezone: true }).notNull(),
    validTo: timestamp('valid_to', { withTimezone: true }).notNull(),
    pfxEncrypted: bytea('pfx_encrypted'),
    passwordEncrypted: bytea('password_encrypted'),
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('store_certificates_active_uq')
      .on(t.storeId)
      .where(sql`${t.deactivatedAt} is null`),
    index('store_certificates_store_idx').on(t.storeId, t.createdAt),
    check('store_certificates_cnpj_format_ck', sql`${t.cnpj} ~ '^[0-9A-Z]{12}[0-9]{2}$'`),
    check('store_certificates_validity_ck', sql`${t.validTo} > ${t.validFrom}`),
    // Ativo: tem arquivo e senha. Desativado: não guarda mais nenhum dos dois.
    check(
      'store_certificates_secrets_ck',
      sql`case when ${t.deactivatedAt} is null
        then ${t.pfxEncrypted} is not null and ${t.passwordEncrypted} is not null
        else ${t.pfxEncrypted} is null and ${t.passwordEncrypted} is null end`,
    ),
  ],
);
