import type {
  PartyResponse,
  StockEntryDetailResponse,
  StockListResponse,
  VehicleResponse,
} from '@notamotors/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fakeChassis,
  fakeCnpj,
  fakeCpf,
  invitedSeller,
  signedUpOwner,
  startApi,
  type TestApi,
} from '../../test/http.js';
import { createDatabase, type Database } from '../db/client.js';
import {
  acquisitions,
  preparationCosts,
  statusEvents,
  stockEntries,
  vehicles,
} from '../db/schema/index.js';
import { withTenant } from '../db/tenant.js';
import { lazySecretBox } from '../crypto/secret-box.js';
import { crvSecurityCodeContext } from './stock.service.js';

interface ErrorBody {
  message: string;
  fields?: Record<string, string[]>;
}

type Owner = Awaited<ReturnType<typeof signedUpOwner>>;
type Browser = Owner['browser'];

describe('stock (purchase entry)', () => {
  let api: TestApi;
  let admin: Database;
  let app: Database; // papel da API, sujeito ao RLS

  beforeAll(async () => {
    api = await startApi();
    admin = createDatabase(process.env.DATABASE_ADMIN_URL ?? '');
    app = createDatabase(process.env.DATABASE_URL ?? '');
  });

  afterAll(async () => {
    await api.close();
    await admin.$client.end();
    await app.$client.end();
  });

  // Dados fictícios (LGPD).
  async function seller(browser: Browser, overrides: Record<string, unknown> = {}) {
    const res = await browser.post('/parties', {
      kind: 'person',
      document: await fakeCpf(),
      name: 'Vendedor Fictício',
      ...overrides,
    });
    return (await res.json()) as PartyResponse;
  }

  const newVehicle = (overrides: Record<string, unknown> = {}) => ({
    category: 'car',
    chassis: fakeChassis(),
    plate: 'TST1A23',
    brand: 'Volkswagen',
    model: 'Gol',
    manufactureYear: 2019,
    modelYear: 2020,
    ...overrides,
  });

  async function purchase(browser: Browser, body: Record<string, unknown>) {
    const res = await browser.post('/stock/purchases', {
      acquiredOn: '2026-11-20',
      entryDate: '2026-11-21',
      entryKm: 52000,
      amount: '45.000,50',
      ...body,
    });
    return { res, json: (await res.json()) as StockEntryDetailResponse & ErrorBody };
  }

  it('creates vehicle, stock entry, purchase and first history event in one go', async () => {
    const { browser, storeId } = await signedUpOwner(api.baseUrl);
    const s = await seller(browser);
    const { res, json } = await purchase(browser, {
      sellerPartyId: s.id,
      vehicle: newVehicle({ model: 'Gol Compra' }),
      askingPrice: 5_290_000,
      invoiceKey: '52060433009911002506550120000007800267301615',
      invoiceNumber: '780',
      invoiceSeries: '1',
      invoiceIssuer: 'store',
    });

    expect(res.status).toBe(201);
    expect(json).toMatchObject({
      status: 'available',
      entryDate: '2026-11-21',
      entryKm: 52000,
      askingPrice: 5_290_000,
      reservedParty: null,
      vehicle: { model: 'Gol Compra' },
      acquisition: {
        kind: 'purchase',
        seller: { id: s.id, name: 'Vendedor Fictício' },
        sellerFiscalType: 'person',
        acquiredOn: '2026-11-20',
        amount: 4_500_050,
        invoiceKey: '52060433009911002506550120000007800267301615',
        invoiceIssuer: 'store',
        presumedCreditAmount: null,
        presumedCreditValidated: false,
      },
    });
    expect(json.events).toEqual([
      expect.objectContaining({
        fromStatus: null,
        toStatus: 'available',
        note: 'Entrada por compra',
      }),
    ]);

    // Dinheiro gravado como NUMERIC exato.
    const [acq] = await admin
      .select()
      .from(acquisitions)
      .where(eq(acquisitions.id, json.acquisition!.id));
    expect(acq!).toMatchObject({ storeId, amount: '45000.50' });
  });

  it('uses an already registered vehicle', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    const s = await seller(browser);
    const v = (await (await browser.post('/vehicles', newVehicle())).json()) as VehicleResponse;
    const { res, json } = await purchase(browser, { sellerPartyId: s.id, vehicleId: v.id });
    expect(res.status).toBe(201);
    expect(json.vehicle.id).toBe(v.id);
  });

  it('copies the seller fiscal type at the purchase date', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    const company = await seller(browser, {
      kind: 'company',
      document: await fakeCnpj(),
      name: 'Revenda Fictícia Ltda',
      companyTaxRegime: 'regular',
    });
    const { json } = await purchase(browser, { sellerPartyId: company.id, vehicle: newVehicle() });
    expect(json.acquisition!.sellerFiscalType).toBe('company_regular');

    // Mudar o regime depois não muda a compra.
    await browser.request('PUT', `/parties/${company.id}`, {
      kind: 'company',
      document: company.document,
      name: company.name,
      companyTaxRegime: 'simples',
    });
    const again = (await (
      await browser.get(`/stock/${json.id}`)
    ).json()) as StockEntryDetailResponse;
    expect(again.acquisition!.sellerFiscalType).toBe('company_regular');
  });

  it('refuses a seller without document or a company without regime (422)', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    const noDoc = await seller(browser, { document: null });
    const a = await purchase(browser, { sellerPartyId: noDoc.id, vehicle: newVehicle() });
    expect(a.res.status).toBe(422);
    expect(a.json.fields?.sellerPartyId).toEqual([
      'Complete o CPF/CNPJ do vendedor antes de registrar a compra',
    ]);

    const noRegime = await seller(browser, { kind: 'company', document: await fakeCnpj() });
    const b = await purchase(browser, { sellerPartyId: noRegime.id, vehicle: newVehicle() });
    expect(b.res.status).toBe(422);
    expect(b.json.fields?.sellerPartyId?.[0]).toMatch(/regime tributário/);

    // Nada foi gravado: nem o veículo novo.
    const list = (await (await browser.get('/vehicles')).json()) as { total: number };
    expect(list.total).toBe(0);
  });

  it('refuses future dates using the database clock', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    const s = await seller(browser);
    const { res, json } = await purchase(browser, {
      sellerPartyId: s.id,
      vehicle: newVehicle(),
      acquiredOn: '2099-01-01',
      entryDate: '2099-01-01',
    });
    expect(res.status).toBe(422);
    expect(json.fields?.acquiredOn).toEqual(['A data da compra não pode ser no futuro']);
  });

  it('refuses a vehicle that is already in stock, and a duplicate chassis', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    const s = await seller(browser);
    const vehicle = newVehicle();
    const first = await purchase(browser, { sellerPartyId: s.id, vehicle });
    expect(first.res.status).toBe(201);

    const again = await purchase(browser, {
      sellerPartyId: s.id,
      vehicleId: first.json.vehicle.id,
    });
    expect(again.res.status).toBe(409);
    expect(again.json.message).toBe('Este veículo já está no estoque');

    const dupChassis = await purchase(browser, { sellerPartyId: s.id, vehicle });
    expect(dupChassis.res.status).toBe(409);
    expect(dupChassis.json.message).toBe('Já existe um veículo com este chassi nesta loja');
  });

  it('validates the body with Portuguese messages (400)', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    const s = await seller(browser);
    const { res, json } = await purchase(browser, {
      sellerPartyId: s.id,
      vehicle: newVehicle(),
      amount: '0',
      entryKm: -1,
      invoiceKey: '123',
    });
    expect(res.status).toBe(400);
    expect(json.fields).toMatchObject({
      amount: ['Informe o valor da compra'],
      entryKm: ['Quilometragem inválida'],
      invoiceKey: ['Chave da nota inválida (44 números)'],
    });
  });

  it('lists open entries by default, filters by status and searches by vehicle', async () => {
    const { browser, storeId, userId } = await signedUpOwner(api.baseUrl);
    const s = await seller(browser);
    const gol = await purchase(browser, {
      sellerPartyId: s.id,
      vehicle: newVehicle({ model: 'Gol' }),
      acquiredOn: '2026-11-01',
      entryDate: '2026-11-01',
    });
    await purchase(browser, {
      sellerPartyId: s.id,
      vehicle: newVehicle({ brand: 'Fiat', model: 'Uno', plate: 'UNO1234' }),
    });
    // Simula a venda (bloco Vendas): a entrada do Gol sai do estoque.
    await withTenant(app, { storeId, userId }, (tx) =>
      tx.update(stockEntries).set({ status: 'sold' }).where(eq(stockEntries.id, gol.json.id)),
    );

    const open = (await (await browser.get('/stock')).json()) as StockListResponse;
    expect(open.items.map((e) => e.vehicle.model)).toEqual(['Uno']);
    expect(open.items[0]!.acquisition!.amount).toBe(4_500_050);

    const sold = (await (await browser.get('/stock?status=sold')).json()) as StockListResponse;
    expect(sold.items.map((e) => e.vehicle.model)).toEqual(['Gol']);

    const all = (await (await browser.get('/stock?status=all')).json()) as StockListResponse;
    expect(all.items.map((e) => e.vehicle.model)).toEqual(['Uno', 'Gol']);

    const byPlate = (await (
      await browser.get('/stock?status=all&q=uno-1')
    ).json()) as StockListResponse;
    expect(byPlate.items.map((e) => e.vehicle.model)).toEqual(['Uno']);
    expect(byPlate.total).toBe(1);
  });

  it('a vehicle sold can come back to stock (new entry)', async () => {
    const { browser, storeId, userId } = await signedUpOwner(api.baseUrl);
    const s = await seller(browser);
    const first = await purchase(browser, { sellerPartyId: s.id, vehicle: newVehicle() });
    await withTenant(app, { storeId, userId }, (tx) =>
      tx.update(stockEntries).set({ status: 'sold' }).where(eq(stockEntries.id, first.json.id)),
    );
    const back = await purchase(browser, { sellerPartyId: s.id, vehicleId: first.json.vehicle.id });
    expect(back.res.status).toBe(201);
    expect(back.json.id).not.toBe(first.json.id);
  });

  it('the status history only grows: the API role cannot change or delete events', async () => {
    const { browser, storeId, userId } = await signedUpOwner(api.baseUrl);
    const s = await seller(browser);
    const { json } = await purchase(browser, { sellerPartyId: s.id, vehicle: newVehicle() });

    for (const attempt of [
      () =>
        withTenant(app, { storeId, userId }, (tx) =>
          tx.update(statusEvents).set({ note: 'x' }).where(eq(statusEvents.stockEntryId, json.id)),
        ),
      () =>
        withTenant(app, { storeId, userId }, (tx) =>
          tx.delete(statusEvents).where(eq(statusEvents.stockEntryId, json.id)),
        ),
    ]) {
      await expect(attempt()).rejects.toThrow();
    }
    const rows = await admin
      .select()
      .from(statusEvents)
      .where(eq(statusEvents.stockEntryId, json.id));
    expect(rows).toHaveLength(1);
  });

  describe('reservation', () => {
    async function inStock() {
      const owner = await signedUpOwner(api.baseUrl);
      const s = await seller(owner.browser);
      const buyer = await seller(owner.browser, { name: 'Comprador Interessado' });
      const { json } = await purchase(owner.browser, {
        sellerPartyId: s.id,
        vehicle: newVehicle(),
      });
      return { ...owner, entry: json, buyer };
    }

    it('reserves for a person and releases, recording both in the history', async () => {
      const { browser, entry, buyer } = await inStock();
      const res = await browser.post(`/stock/${entry.id}/reserve`, {
        partyId: buyer.id,
        until: '2099-12-31',
        note: 'Sinal combinado',
      });
      expect(res.status).toBe(200);
      const reserved = (await res.json()) as StockEntryDetailResponse;
      expect(reserved).toMatchObject({
        status: 'reserved',
        reservedParty: { id: buyer.id, name: 'Comprador Interessado' },
        reservedUntil: '2099-12-31',
      });

      // Sem corpo também funciona.
      const released = await browser.post(`/stock/${entry.id}/release`);
      expect(released.status).toBe(200);
      const after = (await released.json()) as StockEntryDetailResponse;
      expect(after).toMatchObject({
        status: 'available',
        reservedParty: null,
        reservedUntil: null,
      });
      expect(after.events.map((e) => [e.fromStatus, e.toStatus, e.note])).toEqual([
        [null, 'available', 'Entrada por compra'],
        ['available', 'reserved', 'Sinal combinado'],
        ['reserved', 'available', null],
      ]);
    });

    it('cannot reserve twice nor release what is not reserved (409)', async () => {
      const { browser, entry, buyer } = await inStock();
      const release = await browser.post(`/stock/${entry.id}/release`, {});
      expect(release.status).toBe(409);
      expect(((await release.json()) as ErrorBody).message).toBe('Este veículo não está reservado');

      expect((await browser.post(`/stock/${entry.id}/reserve`, { partyId: buyer.id })).status).toBe(
        200,
      );
      const twice = await browser.post(`/stock/${entry.id}/reserve`, { partyId: buyer.id });
      expect(twice.status).toBe(409);
      expect(((await twice.json()) as ErrorBody).message).toBe(
        'Só é possível reservar um veículo disponível',
      );
    });

    it('two reservations at the same time: only one wins', async () => {
      const { browser, entry, buyer } = await inStock();
      const results = await Promise.all(
        [1, 2, 3].map(() => browser.post(`/stock/${entry.id}/reserve`, { partyId: buyer.id })),
      );
      expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
      const detail = (await (
        await browser.get(`/stock/${entry.id}`)
      ).json()) as StockEntryDetailResponse;
      expect(detail.events.filter((e) => e.toStatus === 'reserved')).toHaveLength(1);
    });

    it('refuses a deadline in the past and a person from another store (422)', async () => {
      const { browser, entry, buyer } = await inStock();
      const past = await browser.post(`/stock/${entry.id}/reserve`, {
        partyId: buyer.id,
        until: '2020-01-01',
      });
      expect(past.status).toBe(422);
      expect(((await past.json()) as ErrorBody).fields?.until).toEqual([
        'O prazo da reserva não pode ser no passado',
      ]);

      const other = await signedUpOwner(api.baseUrl);
      const stranger = await seller(other.browser);
      const res = await browser.post(`/stock/${entry.id}/reserve`, { partyId: stranger.id });
      expect(res.status).toBe(422);
      expect(((await res.json()) as ErrorBody).fields?.partyId).toEqual(['Pessoa não encontrada']);
    });

    it('store B cannot reserve or release store A vehicles (404)', async () => {
      const { entry } = await inStock();
      const b = await signedUpOwner(api.baseUrl);
      const buyerB = await seller(b.browser);
      expect(
        (await b.browser.post(`/stock/${entry.id}/reserve`, { partyId: buyerB.id })).status,
      ).toBe(404);
      expect((await b.browser.post(`/stock/${entry.id}/release`, {})).status).toBe(404);
      const [row] = await admin.select().from(stockEntries).where(eq(stockEntries.id, entry.id));
      expect(row!.status).toBe('available');
    });
  });

  describe('preparation costs', () => {
    async function inStock() {
      const owner = await signedUpOwner(api.baseUrl);
      const s = await seller(owner.browser);
      const { json } = await purchase(owner.browser, {
        sellerPartyId: s.id,
        vehicle: newVehicle(),
        amount: '45.000,50',
      });
      return { ...owner, entry: json };
    }

    const cost = (overrides: Record<string, unknown> = {}) => ({
      category: 'bodywork',
      description: 'Pintura do para-choque',
      amount: '850,00',
      incurredOn: '2026-11-25',
      ...overrides,
    });

    async function addCost(browser: Browser, entryId: string, body: unknown) {
      const res = await browser.post(`/stock/${entryId}/costs`, body);
      return { res, json: (await res.json()) as StockEntryDetailResponse & ErrorBody };
    }

    it('adds costs and returns preparation total and total cost', async () => {
      const { browser, entry } = await inStock();
      expect(entry).toMatchObject({ preparationTotal: 0, totalCost: 4_500_050 });

      const workshop = await seller(browser, {
        kind: 'company',
        document: await fakeCnpj(),
        name: 'Funilaria Fictícia',
        companyTaxRegime: 'simples',
      });
      const first = await addCost(browser, entry.id, cost({ supplierPartyId: workshop.id }));
      expect(first.res.status).toBe(201);
      const second = await addCost(
        browser,
        entry.id,
        cost({ category: 'cleaning', description: 'Higienização', amount: '0,10' }),
      );
      expect(second.json).toMatchObject({ preparationTotal: 85_010, totalCost: 4_585_060 });
      expect(
        second.json.costs.map((c) => [c.category, c.amount, c.supplier?.name ?? null]),
      ).toEqual([
        ['bodywork', 85_000, 'Funilaria Fictícia'],
        ['cleaning', 10, null],
      ]);

      // A lista também traz o total.
      const list = (await (await browser.get('/stock')).json()) as StockListResponse;
      expect(list.items[0]).toMatchObject({ preparationTotal: 85_010, totalCost: 4_585_060 });
    });

    it('edits and deletes a cost', async () => {
      const { browser, entry } = await inStock();
      const { json } = await addCost(browser, entry.id, cost());
      const costId = json.costs[0]!.id;

      const put = await browser.request(
        'PUT',
        `/stock/${entry.id}/costs/${costId}`,
        cost({ amount: '900' }),
      );
      expect(put.status).toBe(200);
      expect(((await put.json()) as StockEntryDetailResponse).preparationTotal).toBe(90_000);

      const del = await browser.request('DELETE', `/stock/${entry.id}/costs/${costId}`);
      expect(del.status).toBe(200);
      expect((await del.json()) as StockEntryDetailResponse).toMatchObject({
        costs: [],
        preparationTotal: 0,
      });
      expect((await browser.request('DELETE', `/stock/${entry.id}/costs/${costId}`)).status).toBe(
        404,
      );
    });

    it('validates: 400 for the body, 422 for future date or supplier of another store', async () => {
      const { browser, entry } = await inStock();
      const bad = await addCost(browser, entry.id, cost({ amount: '0', description: '' }));
      expect(bad.res.status).toBe(400);
      expect(bad.json.fields).toMatchObject({
        amount: ['Informe o valor'],
        description: ['Descreva o custo'],
      });

      const future = await addCost(browser, entry.id, cost({ incurredOn: '2099-01-01' }));
      expect(future.res.status).toBe(422);
      expect(future.json.fields?.incurredOn).toEqual(['A data do custo não pode ser no futuro']);

      const other = await signedUpOwner(api.baseUrl);
      const stranger = await seller(other.browser);
      const foreign = await addCost(browser, entry.id, cost({ supplierPartyId: stranger.id }));
      expect(foreign.res.status).toBe(422);
      expect(foreign.json.fields?.supplierPartyId).toEqual(['Fornecedor não encontrado']);
    });

    it('costs are frozen once the vehicle is sold (409)', async () => {
      const { browser, entry, storeId, userId } = await inStock();
      const { json } = await addCost(browser, entry.id, cost());
      const costId = json.costs[0]!.id;
      await withTenant(app, { storeId, userId }, (tx) =>
        tx.update(stockEntries).set({ status: 'sold' }).where(eq(stockEntries.id, entry.id)),
      );

      const message = 'Veículo vendido: os custos não podem mais ser alterados';
      const add = await addCost(browser, entry.id, cost());
      expect(add.res.status).toBe(409);
      expect(add.json.message).toBe(message);
      expect(
        (await browser.request('PUT', `/stock/${entry.id}/costs/${costId}`, cost())).status,
      ).toBe(409);
      expect((await browser.request('DELETE', `/stock/${entry.id}/costs/${costId}`)).status).toBe(
        409,
      );
    });

    it('store B cannot add, edit or delete costs of store A (404)', async () => {
      const { browser, entry } = await inStock();
      const { json } = await addCost(browser, entry.id, cost());
      const costId = json.costs[0]!.id;
      const b = await signedUpOwner(api.baseUrl);

      expect((await b.browser.post(`/stock/${entry.id}/costs`, cost())).status).toBe(404);
      expect(
        (await b.browser.request('PUT', `/stock/${entry.id}/costs/${costId}`, cost())).status,
      ).toBe(404);
      expect((await b.browser.request('DELETE', `/stock/${entry.id}/costs/${costId}`)).status).toBe(
        404,
      );
      const [row] = await admin
        .select()
        .from(preparationCosts)
        .where(eq(preparationCosts.id, costId));
      expect(row!.amount).toBe('850.00');
    });

    it('a cost of one entry cannot be changed through another entry of the same store', async () => {
      const { browser, entry } = await inStock();
      const s = await seller(browser);
      const { json: other } = await purchase(browser, {
        sellerPartyId: s.id,
        vehicle: newVehicle(),
      });
      const { json } = await addCost(browser, entry.id, cost());
      const costId = json.costs[0]!.id;
      expect((await browser.request('DELETE', `/stock/${other.id}/costs/${costId}`)).status).toBe(
        404,
      );
    });
  });

  describe('RENAVE documents', () => {
    const docs = {
      crvNumber: '0123.4567.890',
      crvSecurityCode: '98765432101',
      sellerSignatureKind: 'electronic',
      sellerSignedAt: '2026-11-20T14:30',
      entryCheckKind: 'inspection',
      entryCheckReference: 'LAUDO-0001',
      entryCheckOn: '2026-11-21',
    };

    async function inStock(documents?: unknown) {
      const owner = await signedUpOwner(api.baseUrl);
      const s = await seller(owner.browser);
      const { res, json } = await purchase(owner.browser, {
        sellerPartyId: s.id,
        vehicle: newVehicle(),
        documents,
      });
      return { ...owner, res, entry: json };
    }

    async function putDocuments(browser: Browser, entryId: string, body: unknown) {
      const res = await browser.request('PUT', `/stock/${entryId}/documents`, body);
      return { res, json: (await res.json()) as StockEntryDetailResponse & ErrorBody };
    }

    it('saves them on the purchase, storing the signature time in UTC (Brazil time in and out)', async () => {
      const { res, entry } = await inStock(docs);
      expect(res.status).toBe(201);
      expect(entry.acquisition!.documents).toEqual({
        crvNumber: '01234567890',
        crvSecurityCode: '98765432101',
        hasCrvSecurityCode: true,
        sellerSignatureKind: 'electronic',
        sellerSignedAt: '2026-11-20T14:30',
        entryCheckKind: 'inspection',
        entryCheckReference: 'LAUDO-0001',
        entryCheckOn: '2026-11-21',
      });
      const [acq] = await admin
        .select({ signedAt: acquisitions.sellerSignedAt })
        .from(acquisitions)
        .where(eq(acquisitions.id, entry.acquisition!.id));
      expect(acq!.signedAt!.toISOString()).toBe('2026-11-20T17:30:00.000Z');
    });

    it('stores the CRV security code encrypted, bound to the store and the stock entry', async () => {
      const { browser, entry, storeId } = await inStock(docs);
      const read = async () =>
        (
          await admin
            .select({ code: acquisitions.crvSecurityCodeEncrypted })
            .from(acquisitions)
            .where(eq(acquisitions.id, entry.acquisition!.id))
        )[0]!.code!;

      const sealed = await read();
      expect(sealed.toString('latin1')).not.toContain('98765432101');
      const box = lazySecretBox();
      expect(box.open(sealed, crvSecurityCodeContext(storeId, entry.id)).toString()).toBe(
        '98765432101',
      );
      // Copiado para outra entrada (ou outra loja), não abre.
      expect(() =>
        box.open(sealed, crvSecurityCodeContext(storeId, crypto.randomUUID())),
      ).toThrow();

      // Editar grava um novo segredo; apagar o código zera a coluna.
      await putDocuments(browser, entry.id, { ...docs, crvSecurityCode: '111' });
      expect(box.open(await read(), crvSecurityCodeContext(storeId, entry.id)).toString()).toBe(
        '111',
      );
      const { json } = await putDocuments(browser, entry.id, { ...docs, crvSecurityCode: '' });
      expect(json.acquisition!.documents).toMatchObject({
        crvSecurityCode: null,
        hasCrvSecurityCode: false,
      });
    });

    it('are optional on the purchase and can be filled in later by the owner', async () => {
      const { browser, entry } = await inStock();
      expect(entry.acquisition!.documents).toMatchObject({
        crvNumber: null,
        hasCrvSecurityCode: false,
        sellerSignatureKind: null,
      });

      const { res, json } = await putDocuments(browser, entry.id, {
        crvNumber: '555',
        sellerSignatureKind: 'notarized',
        sellerSignedAt: '2026-11-19',
        entryCheckKind: 'prior_identification',
      });
      expect(res.status).toBe(200);
      expect(json.acquisition!.documents).toEqual({
        crvNumber: '555',
        crvSecurityCode: null,
        hasCrvSecurityCode: false,
        sellerSignatureKind: 'notarized',
        sellerSignedAt: '2026-11-19',
        entryCheckKind: 'prior_identification',
        entryCheckReference: null,
        entryCheckOn: null,
      });

      // Substitui tudo: campo vazio apaga.
      const cleared = await putDocuments(browser, entry.id, {});
      expect(cleared.json.acquisition!.documents.crvNumber).toBeNull();
      expect(cleared.json.acquisition!.documents.sellerSignatureKind).toBeNull();
    });

    it('the entry invoice can be filled in later too (it is a RENAVE item)', async () => {
      const { browser, entry } = await inStock();
      expect(entry.acquisition!.invoiceKey).toBeNull();

      const { res, json } = await putDocuments(browser, entry.id, {
        invoiceKey: '5206 0433 0099 1100 2506 5501 2000 0007 8002 6730 1615',
        invoiceNumber: '780',
        invoiceSeries: '1',
        invoiceIssuer: 'store',
        crvNumber: '555',
      });
      expect(res.status).toBe(200);
      expect(json.acquisition).toMatchObject({
        invoiceKey: '52060433009911002506550120000007800267301615',
        invoiceNumber: '780',
        invoiceSeries: '1',
        invoiceIssuer: 'store',
        documents: { crvNumber: '555' },
      });

      const bad = await putDocuments(browser, entry.id, { invoiceKey: '123' });
      expect(bad.res.status).toBe(400);
      expect(bad.json.fields?.invoiceKey).toEqual(['Chave da nota inválida (44 números)']);
    });

    it('validates: 400 for the body, 422 for dates in the future', async () => {
      const { browser, entry } = await inStock();
      const bad = await putDocuments(browser, entry.id, {
        crvNumber: 'ABC',
        sellerSignatureKind: 'electronic',
        sellerSignedAt: '2026-11-20',
      });
      expect(bad.res.status).toBe(400);
      expect(bad.json.fields).toMatchObject({
        crvNumber: ['Número do CRV inválido (só números)'],
        sellerSignedAt: ['Data e hora inválidas'],
      });

      const future = await putDocuments(browser, entry.id, {
        sellerSignatureKind: 'electronic',
        sellerSignedAt: '2099-01-01T10:00',
        entryCheckKind: 'inspection',
        entryCheckOn: '2099-01-01',
      });
      expect(future.res.status).toBe(422);
      expect(future.json.fields?.sellerSignedAt).toEqual(['A assinatura não pode ser no futuro']);

      const onPurchase = await inStock({
        entryCheckKind: 'inspection',
        entryCheckOn: '2099-01-01',
      });
      expect(onPurchase.res.status).toBe(422);
      expect(onPurchase.entry.fields?.['documents.entryCheckOn']).toEqual([
        'A data não pode ser no futuro',
      ]);
    });

    it('are frozen once the vehicle is sold (409)', async () => {
      const { browser, entry, storeId, userId } = await inStock();
      await withTenant(app, { storeId, userId }, (tx) =>
        tx.update(stockEntries).set({ status: 'sold' }).where(eq(stockEntries.id, entry.id)),
      );
      const { res, json } = await putDocuments(browser, entry.id, { crvNumber: '1' });
      expect(res.status).toBe(409);
      expect(json.message).toBe('Veículo vendido: os dados do RENAVE não podem mais ser alterados');
    });

    it('a seller sees whether the security code was given, never the code, and cannot edit', async () => {
      const owner = await inStock(docs);
      const { browser: sellerBrowser } = await invitedSeller(api.baseUrl, owner.browser);
      const read = (await (
        await sellerBrowser.get(`/stock/${owner.entry.id}`)
      ).json()) as StockEntryDetailResponse;
      expect(read.acquisition!.documents).toMatchObject({
        crvNumber: '01234567890',
        crvSecurityCode: null,
        hasCrvSecurityCode: true,
      });
      const list = (await (await sellerBrowser.get('/stock')).json()) as StockListResponse;
      expect(list.items[0]!.acquisition!.documents.crvSecurityCode).toBeNull();

      const edit = await putDocuments(sellerBrowser, owner.entry.id, {});
      expect(edit.res.status).toBe(403);
      expect(edit.json.message).toBe('Só o dono da loja pode preencher os dados do RENAVE');
    });

    it('store B cannot edit store A documents (404)', async () => {
      const { entry } = await inStock();
      const other = await signedUpOwner(api.baseUrl);
      expect((await putDocuments(other.browser, entry.id, { crvNumber: '1' })).res.status).toBe(
        404,
      );
    });
  });

  describe('what a seller sees', () => {
    it('only the vehicle price: no purchase amount, costs, totals or margin; cannot buy or add costs', async () => {
      const owner = await signedUpOwner(api.baseUrl);
      const s = await seller(owner.browser);
      const { json: entry } = await purchase(owner.browser, {
        sellerPartyId: s.id,
        vehicle: newVehicle(),
        askingPrice: '52.900',
      });
      await owner.browser.post(`/stock/${entry.id}/costs`, {
        category: 'cleaning',
        description: 'Lavagem',
        amount: '100',
        incurredOn: '2026-11-21',
      });
      const { browser: sellerBrowser } = await invitedSeller(api.baseUrl, owner.browser);

      const detail = (await (
        await sellerBrowser.get(`/stock/${entry.id}`)
      ).json()) as StockEntryDetailResponse;
      expect(detail).toMatchObject({
        askingPrice: 5_290_000,
        preparationTotal: null,
        totalCost: null,
        costs: [],
        acquisition: { amount: null, sellerFiscalType: 'person' },
      });
      const list = (await (await sellerBrowser.get('/stock')).json()) as StockListResponse;
      expect(list.items[0]).toMatchObject({ totalCost: null, acquisition: { amount: null } });

      // O dono continua vendo tudo.
      const ownerView = (await (
        await owner.browser.get(`/stock/${entry.id}`)
      ).json()) as StockEntryDetailResponse;
      expect(ownerView).toMatchObject({ preparationTotal: 10_000, totalCost: 4_510_050 });

      const buy = await sellerBrowser.post('/stock/purchases', {
        sellerPartyId: s.id,
        vehicle: newVehicle(),
        acquiredOn: '2026-11-20',
        entryDate: '2026-11-20',
        entryKm: 0,
        amount: '1.000',
      });
      expect(buy.status).toBe(403);
      expect(((await buy.json()) as ErrorBody).message).toBe(
        'Só o dono da loja pode dar entrada por compra',
      );
      const cost = await sellerBrowser.post(`/stock/${entry.id}/costs`, {
        category: 'other',
        description: 'X',
        amount: '1',
        incurredOn: '2026-11-21',
      });
      expect(cost.status).toBe(403);

      // Reservar continua liberado para o vendedor.
      const reserve = await sellerBrowser.post(`/stock/${entry.id}/reserve`, { partyId: s.id });
      expect(reserve.status).toBe(200);
      expect(((await reserve.json()) as StockEntryDetailResponse).totalCost).toBeNull();
    });
  });

  it('answers 404 for an unknown or malformed id', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    expect((await browser.get('/stock/01a21cdf-8354-7899-b050-eac7627aff25')).status).toBe(404);
    expect((await browser.get('/stock/nao-e-um-id')).status).toBe(404);
  });

  describe('isolation between stores', () => {
    it('store B cannot list or read store A stock, nor buy using store A seller or vehicle', async () => {
      const a = await signedUpOwner(api.baseUrl);
      const b = await signedUpOwner(api.baseUrl);
      const sellerA = await seller(a.browser);
      const { json: entryA } = await purchase(a.browser, {
        sellerPartyId: sellerA.id,
        vehicle: newVehicle(),
      });

      const listB = (await (await b.browser.get('/stock?status=all')).json()) as StockListResponse;
      expect(listB).toMatchObject({ items: [], total: 0 });
      expect((await b.browser.get(`/stock/${entryA.id}`)).status).toBe(404);

      const sellerB = await seller(b.browser);
      const withSellerA = await purchase(b.browser, {
        sellerPartyId: sellerA.id,
        vehicle: newVehicle(),
      });
      expect(withSellerA.res.status).toBe(422);
      expect(withSellerA.json.fields?.sellerPartyId).toEqual(['Vendedor não encontrado']);

      const withVehicleA = await purchase(b.browser, {
        sellerPartyId: sellerB.id,
        vehicleId: entryA.vehicle.id,
      });
      expect(withVehicleA.res.status).toBe(422);
      expect(withVehicleA.json.fields?.vehicleId).toEqual(['Veículo não encontrado']);

      const rows = await admin.select().from(vehicles).where(eq(vehicles.storeId, b.storeId));
      expect(rows).toHaveLength(0);
    });
  });

  it('requires login', async () => {
    const res = await fetch(`${api.baseUrl}/stock`);
    expect(res.status).toBe(401);
  });
});
