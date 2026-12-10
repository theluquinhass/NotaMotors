import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Browser, fakeChassis, fakeSignup, startApi, type TestApi } from '../../test/http.js';
import { createDatabase, type Database } from './client.js';
import { asPgError } from './errors.js';
import {
  acquisitions,
  invoiceCorrections,
  invoiceIssuances,
  memberships,
  parties,
  preparationCosts,
  salePayments,
  sales,
  statusEvents,
  stockEntries,
  storeInvites,
  storeTaxRegimes,
  storeExpenses,
  stores,
  subscriptions,
  vehicles,
} from './schema/index.js';
import { withTenant } from './tenant.js';

const PG_INSUFFICIENT_PRIVILEGE = '42501';
const PG_FOREIGN_KEY_VIOLATION = '23503';

const fakeVehicle = () => ({
  category: 'car' as const,
  chassis: fakeChassis(),
  brand: 'Marca fictícia',
  model: 'Modelo fictício',
  manufactureYear: 2020,
  modelYear: 2020,
});

/**
 * Teste modelo de isolamento entre lojas. Todo recurso novo da loja ganha um bloco aqui
 * (ou um teste igual no próprio módulo): a loja A não lê, não altera e não grava na loja B.
 *
 * Roda com o mesmo papel de banco da API (notamotors_app), sujeito ao RLS.
 */
describe('tenant isolation (RLS)', () => {
  let api: TestApi;
  let app: Database; // papel da API
  let storeA: string;
  let storeB: string;
  let userA: string;
  let userB: string;
  let vehicleB: string;

  beforeAll(async () => {
    api = await startApi();
    app = createDatabase(process.env.DATABASE_URL ?? '');

    const signup = async () => {
      const res = await new Browser(api.baseUrl).post('/auth/signup', fakeSignup());
      return (await res.json()) as { storeId: string; userId: string };
    };
    ({ storeId: storeA, userId: userA } = await signup());
    ({ storeId: storeB, userId: userB } = await signup());

    // Um regime, uma pessoa e um veículo em cada loja, gravados pelo próprio papel da API com o contexto certo.
    for (const storeId of [storeA, storeB]) {
      await withTenant(app, { storeId }, async (tx) => {
        await tx
          .insert(storeTaxRegimes)
          .values({ storeId, regime: 'simples', validFrom: '2026-01-01' });
        const [party] = await tx
          .insert(parties)
          .values({ storeId, kind: 'person', name: 'Pessoa fictícia' })
          .returning();
        const [vehicle] = await tx
          .insert(vehicles)
          .values({ ...fakeVehicle(), storeId })
          .returning();
        const [entry] = await tx
          .insert(stockEntries)
          .values({ storeId, vehicleId: vehicle!.id, entryDate: '2026-11-01', entryKm: 0 })
          .returning();
        await tx.insert(acquisitions).values({
          storeId,
          stockEntryId: entry!.id,
          kind: 'purchase',
          sellerPartyId: party!.id,
          sellerFiscalType: 'person',
          acquiredOn: '2026-11-01',
          amount: '1000.00',
        });
        await tx
          .insert(statusEvents)
          .values({ storeId, stockEntryId: entry!.id, toStatus: 'available' });
        await tx.insert(preparationCosts).values({
          storeId,
          stockEntryId: entry!.id,
          category: 'cleaning',
          description: 'Custo fictício',
          amount: '100.00',
          incurredOn: '2026-11-01',
        });
        await tx.insert(storeExpenses).values({
          storeId,
          category: 'rent',
          description: 'Despesa fictícia',
          amount: '500.00',
          referenceMonth: '2026-11-01',
        });
        const [sale] = await tx
          .insert(sales)
          .values({
            storeId,
            stockEntryId: entry!.id,
            buyerPartyId: party!.id,
            salespersonUserId: storeId === storeA ? userA : userB,
            soldOn: '2026-11-02',
            price: '2000.00',
          })
          .returning();
        await tx
          .insert(salePayments)
          .values({ storeId, saleId: sale!.id, method: 'pix', amount: '2000.00' });
        const [issuance] = await tx
          .insert(invoiceIssuances)
          .values({
            storeId,
            saleId: sale!.id,
            reference: `nm-teste-${storeId}`,
            provider: 'fake',
            environment: 'homologation',
          })
          .returning();
        await tx.insert(invoiceCorrections).values({
          storeId,
          issuanceId: issuance!.id,
          text: 'Correção fictícia do endereço',
          status: 'authorized',
          sequence: 1,
        });
        await tx.insert(storeInvites).values({
          storeId,
          email: `convite-${storeId}@exemplo.test`,
          role: 'seller',
          tokenHash: `hash-${storeId}`,
          expiresAt: new Date(Date.now() + 86_400_000),
        });
        if (storeId === storeB) vehicleB = vehicle!.id;
      });
    }
  });

  afterAll(async () => {
    await api.close();
    await app.$client.end();
  });

  const asA = <T>(fn: Parameters<typeof withTenant<T>>[2]) =>
    withTenant(app, { storeId: storeA, userId: userA }, fn);

  it('the API connects with a role that is not superuser and cannot bypass RLS', async () => {
    const { rows } = await app.execute<{ rolsuper: boolean; rolbypassrls: boolean }>(
      sql`select rolsuper, rolbypassrls from pg_roles where rolname = current_user`,
    );
    expect(rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  it('without a store in context, no store data is visible (fails closed)', async () => {
    await withTenant(app, {}, async (tx) => {
      expect(await tx.select().from(stores)).toEqual([]);
      expect(await tx.select().from(subscriptions)).toEqual([]);
      expect(await tx.select().from(storeTaxRegimes)).toEqual([]);
      expect(await tx.select().from(memberships)).toEqual([]);
      expect(await tx.select().from(parties)).toEqual([]);
      expect(await tx.select().from(vehicles)).toEqual([]);
      expect(await tx.select().from(stockEntries)).toEqual([]);
      expect(await tx.select().from(acquisitions)).toEqual([]);
      expect(await tx.select().from(statusEvents)).toEqual([]);
      expect(await tx.select().from(preparationCosts)).toEqual([]);
      expect(await tx.select().from(sales)).toEqual([]);
      expect(await tx.select().from(salePayments)).toEqual([]);
      expect(await tx.select().from(storeInvites)).toEqual([]);
      expect(await tx.select().from(invoiceIssuances)).toEqual([]);
      expect(await tx.select().from(invoiceCorrections)).toEqual([]);
      expect(await tx.select().from(storeExpenses)).toEqual([]);
    });
    // Fora de transação nenhuma, também nada.
    expect(await app.select().from(stores)).toEqual([]);
  });

  it('store A reads only its own rows', async () => {
    await asA(async (tx) => {
      expect((await tx.select().from(stores)).map((r) => r.id)).toEqual([storeA]);
      expect((await tx.select().from(subscriptions)).map((r) => r.storeId)).toEqual([storeA]);
      expect((await tx.select().from(storeTaxRegimes)).map((r) => r.storeId)).toEqual([storeA]);
      expect((await tx.select().from(memberships)).map((r) => r.storeId)).toEqual([storeA]);
      expect((await tx.select().from(parties)).map((r) => r.storeId)).toEqual([storeA]);
      expect((await tx.select().from(vehicles)).map((r) => r.storeId)).toEqual([storeA]);
      expect((await tx.select().from(stockEntries)).map((r) => r.storeId)).toEqual([storeA]);
      expect((await tx.select().from(acquisitions)).map((r) => r.storeId)).toEqual([storeA]);
      expect((await tx.select().from(statusEvents)).map((r) => r.storeId)).toEqual([storeA]);
      expect((await tx.select().from(preparationCosts)).map((r) => r.storeId)).toEqual([storeA]);
      expect((await tx.select().from(sales)).map((r) => r.storeId)).toEqual([storeA]);
      expect((await tx.select().from(salePayments)).map((r) => r.storeId)).toEqual([storeA]);
      expect((await tx.select().from(storeInvites)).map((r) => r.storeId)).toEqual([storeA]);
      expect((await tx.select().from(invoiceIssuances)).map((r) => r.storeId)).toEqual([storeA]);
      expect((await tx.select().from(invoiceCorrections)).map((r) => r.storeId)).toEqual([storeA]);
      expect((await tx.select().from(storeExpenses)).map((r) => r.storeId)).toEqual([storeA]);
    });
  });

  it('store A cannot read store B even when asking for it by id', async () => {
    await asA(async (tx) => {
      expect(await tx.select().from(stores).where(eq(stores.id, storeB))).toEqual([]);
      expect(
        await tx.select().from(subscriptions).where(eq(subscriptions.storeId, storeB)),
      ).toEqual([]);
    });
  });

  it('store A cannot update or delete store B rows', async () => {
    await asA(async (tx) => {
      const updated = await tx
        .update(subscriptions)
        .set({ manualGrant: true })
        .where(eq(subscriptions.storeId, storeB))
        .returning();
      expect(updated).toEqual([]);

      const renamed = await tx
        .update(stores)
        .set({ name: 'Invadida' })
        .where(eq(stores.id, storeB))
        .returning();
      expect(renamed).toEqual([]);

      const deleted = await tx
        .delete(storeTaxRegimes)
        .where(eq(storeTaxRegimes.storeId, storeB))
        .returning();
      expect(deleted).toEqual([]);
    });
  });

  it('store A cannot insert rows for store B', async () => {
    let error: unknown;
    try {
      await asA((tx) =>
        tx
          .insert(storeTaxRegimes)
          .values({ storeId: storeB, regime: 'regular', validFrom: '2030-01-01' }),
      );
    } catch (e) {
      error = e;
    }
    expect(asPgError(error).code).toBe(PG_INSUFFICIENT_PRIVILEGE);
  });

  it('store A cannot insert, change or delete expenses of store B', async () => {
    await asA(async (tx) => {
      const changed = await tx
        .update(storeExpenses)
        .set({ amount: '1.00' })
        .where(eq(storeExpenses.storeId, storeB))
        .returning();
      expect(changed).toEqual([]);
      const deleted = await tx
        .delete(storeExpenses)
        .where(eq(storeExpenses.storeId, storeB))
        .returning();
      expect(deleted).toEqual([]);
    });
    let error: unknown;
    try {
      await asA((tx) =>
        tx.insert(storeExpenses).values({
          storeId: storeB,
          category: 'rent',
          description: 'Invasão',
          amount: '1.00',
          referenceMonth: '2026-11-01',
        }),
      );
    } catch (e) {
      error = e;
    }
    expect(asPgError(error).code).toBe(PG_INSUFFICIENT_PRIVILEGE);
  });

  it('store A cannot insert people into store B', async () => {
    let error: unknown;
    try {
      await asA((tx) => tx.insert(parties).values({ storeId: storeB, kind: 'person', name: 'X' }));
    } catch (e) {
      error = e;
    }
    expect(asPgError(error).code).toBe(PG_INSUFFICIENT_PRIVILEGE);
  });

  it('store A cannot insert or update vehicles of store B', async () => {
    let error: unknown;
    try {
      await asA((tx) => tx.insert(vehicles).values({ ...fakeVehicle(), storeId: storeB }));
    } catch (e) {
      error = e;
    }
    expect(asPgError(error).code).toBe(PG_INSUFFICIENT_PRIVILEGE);

    await asA(async (tx) => {
      const updated = await tx
        .update(vehicles)
        .set({ model: 'Invadido' })
        .where(eq(vehicles.storeId, storeB))
        .returning();
      expect(updated).toEqual([]);
    });
  });

  it('store A cannot put a store B vehicle in its own stock', async () => {
    let error: unknown;
    try {
      // A FK composta (store_id, vehicle_id) não encontra o veículo da loja B na loja A.
      await asA((tx) =>
        tx
          .insert(stockEntries)
          .values({ storeId: storeA, vehicleId: vehicleB, entryDate: '2026-11-01', entryKm: 0 }),
      );
    } catch (e) {
      error = e;
    }
    expect(asPgError(error).code).toBe(PG_FOREIGN_KEY_VIOLATION);
  });

  it('a sale cannot name a salesperson who is not a member of the store', async () => {
    let error: unknown;
    try {
      // A FK composta (store_id, salesperson_user_id) → memberships recusa o usuário da loja B.
      await asA(async (tx) => {
        const [entry] = await tx.select().from(stockEntries).limit(1);
        const [party] = await tx.select().from(parties).limit(1);
        await tx.insert(sales).values({
          storeId: storeA,
          stockEntryId: entry!.id,
          buyerPartyId: party!.id,
          salespersonUserId: userB,
          soldOn: '2026-11-02',
          price: '1.00',
          status: 'cancelled',
          cancelledAt: new Date(),
        });
      });
    } catch (e) {
      error = e;
    }
    expect(asPgError(error).code).toBe(PG_FOREIGN_KEY_VIOLATION);
  });

  it('the webhook lookup returns only the store of an exact reference', async () => {
    const lookup = async (reference: string) =>
      (
        await app.execute<{ store_id: string | null }>(
          sql`select app_issuance_store_by_reference(${reference}) as store_id`,
        )
      ).rows[0]?.store_id ?? null;
    expect(await lookup(`nm-teste-${storeB}`)).toBe(storeB);
    expect(await lookup('nm-teste-%')).toBeNull();
    expect(await lookup('')).toBeNull();
  });

  it('store A cannot add itself to store B', async () => {
    let error: unknown;
    try {
      await asA((tx) =>
        tx.insert(memberships).values({ storeId: storeB, userId: userA, role: 'owner' }),
      );
    } catch (e) {
      error = e;
    }
    expect(asPgError(error).code).toBe(PG_INSUFFICIENT_PRIVILEGE);
  });

  it('the store context does not leak to the next transaction on the same pool', async () => {
    await asA(async (tx) => expect(await tx.select().from(stores)).toHaveLength(1));
    // Força reaproveitar conexões do pool sem contexto.
    for (let i = 0; i < 5; i++) {
      expect(await app.select().from(stores)).toEqual([]);
    }
  });

  it('correction letters are append-only for the API (no update, no delete)', async () => {
    for (const write of [
      (tx: Parameters<Parameters<typeof asA>[0]>[0]) =>
        tx.update(invoiceCorrections).set({ text: 'Alterada depois do envio' }),
      (tx: Parameters<Parameters<typeof asA>[0]>[0]) => tx.delete(invoiceCorrections),
    ]) {
      let error: unknown;
      try {
        await asA(write);
      } catch (e) {
        error = e;
      }
      expect(asPgError(error).code).toBe(PG_INSUFFICIENT_PRIVILEGE);
    }
  });

  it('the API role cannot change the schema', async () => {
    let error: unknown;
    try {
      await app.execute(sql`alter table stores disable row level security`);
    } catch (e) {
      error = e;
    }
    expect(asPgError(error).code).toBe(PG_INSUFFICIENT_PRIVILEGE);
  });
});
