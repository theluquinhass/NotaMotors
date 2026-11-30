import { sql } from 'drizzle-orm';
import { char, check, index, pgTable, smallint, text, unique, uuid } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns.js';
import { vehicleCategory, vehicleFuel } from './enums.js';
import { stores } from './stores.js';
import { users } from './users.js';

/**
 * Identidade física do veículo. Status, km e data de entrada ficam em `stock_entries`:
 * o mesmo carro pode passar pelo estoque mais de uma vez (vendido e recebido na troca).
 */
export const vehicles = pgTable(
  'vehicles',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    category: vehicleCategory('category').notNull(),
    chassis: char('chassis', { length: 17 }).notNull(),
    // 0 km ainda não tem RENAVAM nem placa.
    renavam: char('renavam', { length: 11 }),
    plate: char('plate', { length: 7 }),
    brand: text('brand').notNull(),
    model: text('model').notNull(),
    version: text('version'),
    manufactureYear: smallint('manufacture_year').notNull(),
    modelYear: smallint('model_year').notNull(),
    color: text('color'),
    fuel: vehicleFuel('fuel'),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => users.id),
    ...timestamps,
  },
  (t) => [
    // Alvo das FKs compostas (store_id, id) de estoque, compra e venda.
    unique('vehicles_store_id_uq').on(t.storeId, t.id),
    unique('vehicles_store_chassis_uq').on(t.storeId, t.chassis),
    unique('vehicles_store_renavam_uq').on(t.storeId, t.renavam),
    index('vehicles_store_plate_idx').on(t.storeId, t.plate),
    index('vehicles_store_brand_model_idx').on(t.storeId, t.brand, t.model),
    check('vehicles_chassis_ck', sql`${t.chassis} ~ '^[A-HJ-NPR-Z0-9]{17}$'`),
    check('vehicles_renavam_ck', sql`${t.renavam} ~ '^[0-9]{11}$'`),
    check('vehicles_plate_ck', sql`${t.plate} ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'`),
    check('vehicles_manufacture_year_ck', sql`${t.manufactureYear} between 1900 and 2100`),
    check(
      'vehicles_model_year_ck',
      sql`${t.modelYear} in (${t.manufactureYear}, ${t.manufactureYear} + 1)`,
    ),
  ],
);
