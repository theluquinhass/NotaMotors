import type {
  PartyResponse,
  SaleListResponse,
  SaleResponse,
  StockEntryDetailResponse,
  StockListResponse,
} from '@notamotors/shared';
import * as argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  Browser,
  fakeChassis,
  fakeCnpj,
  fakeCpf,
  signedUpOwner,
  startApi,
  type TestApi,
} from '../../test/http.js';
import { createDatabase, type Database } from '../db/client.js';
import { memberships, sales, stockEntries, users } from '../db/schema/index.js';

interface ErrorBody {
  message: string;
  fields?: Record<string, string[]>;
}

describe('sales', () => {
  let api: TestApi;
  let admin: Database;

  beforeAll(async () => {
    api = await startApi();
    admin = createDatabase(process.env.DATABASE_ADMIN_URL ?? '');
  });

  afterAll(async () => {
    await api.close();
    await admin.$client.end();
  });

  // Dados fictícios (LGPD).
  async function person(browser: Browser, overrides: Record<string, unknown> = {}) {
    const res = await browser.post('/parties', {
      kind: 'person',
      document: await fakeCpf(),
      name: 'Pessoa Fictícia',
      ...overrides,
    });
    return (await res.json()) as PartyResponse;
  }

  /** Loja com um veículo em estoque (compra de R$ 45.000,00 + nada de custos) e um comprador. */
  async function storeWithCar() {
    const owner = await signedUpOwner(api.baseUrl);
    const supplier = await person(owner.browser, { name: 'Vendedor Original' });
    const buyer = await person(owner.browser, { name: 'Comprador Fictício' });
    const res = await owner.browser.post('/stock/purchases', {
      sellerPartyId: supplier.id,
      vehicle: {
        category: 'car',
        chassis: fakeChassis(),
        plate: 'VND1A23',
        brand: 'Volkswagen',
        model: 'Gol',
        manufactureYear: 2019,
        modelYear: 2020,
      },
      acquiredOn: '2026-11-20',
      entryDate: '2026-11-20',
      entryKm: 52000,
      amount: 4_500_000,
    });
    const entry = (await res.json()) as StockEntryDetailResponse;
    return { ...owner, entry, buyer };
  }

  const draftBody = (
    entryId: string,
    buyerId: string,
    overrides: Record<string, unknown> = {},
  ) => ({
    stockEntryId: entryId,
    buyerPartyId: buyerId,
    soldOn: '2026-11-29',
    price: '52.900,00',
    payments: [
      { method: 'pix', amount: '10.000,00' },
      { method: 'financing', amount: '42.900,00', notes: 'Banco fictício' },
    ],
    ...overrides,
  });

  async function draft(browser: Browser, body: unknown) {
    const res = await browser.post('/sales', body);
    return { res, json: (await res.json()) as SaleResponse & ErrorBody };
  }

  const entryOf = async (browser: Browser, id: string) =>
    (await (await browser.get(`/stock/${id}`)).json()) as StockEntryDetailResponse;

  async function sellerUser(storeId: string) {
    // Vendedor criado direto no banco (ainda não há convite de equipe).
    const email = `vendedor-${crypto.randomUUID()}@exemplo.test`;
    const [user] = await admin
      .insert(users)
      .values({
        name: 'Vendedor da Loja',
        email,
        passwordHash: await argon2.hash('senha-forte-123'),
      })
      .returning();
    await admin.insert(memberships).values({ storeId, userId: user!.id, role: 'seller' });
    const browser = new Browser(api.baseUrl);
    await browser.post('/auth/login', { email, password: 'senha-forte-123' });
    return { browser, user: user! };
  }

  it('creates a draft that does not change the stock', async () => {
    const { browser, entry, buyer, userId } = await storeWithCar();
    const { res, json } = await draft(browser, draftBody(entry.id, buyer.id));

    expect(res.status).toBe(201);
    expect(json).toMatchObject({
      status: 'draft',
      price: 5_290_000,
      paymentsTotal: 5_290_000,
      buyer: { id: buyer.id, name: 'Comprador Fictício' },
      salesperson: { id: userId },
      vehicle: { category: 'car', brand: 'Volkswagen', model: 'Gol', plate: 'VND1A23' },
      stockEntry: { id: entry.id, status: 'available', totalCost: 4_500_000 },
      confirmedAt: null,
    });
    expect(json.payments.map((p) => [p.method, p.amount, p.notes])).toEqual([
      ['pix', 1_000_000, null],
      ['financing', 4_290_000, 'Banco fictício'],
    ]);
    expect((await entryOf(browser, entry.id)).status).toBe('available');
  });

  it('only one open sale per vehicle (409)', async () => {
    const { browser, entry, buyer } = await storeWithCar();
    expect((await draft(browser, draftBody(entry.id, buyer.id))).res.status).toBe(201);
    const again = await draft(browser, draftBody(entry.id, buyer.id));
    expect(again.res.status).toBe(409);
    expect(again.json.message).toBe('Já existe uma venda em aberto para este veículo');
  });

  it('edits a draft replacing the payments', async () => {
    const { browser, entry, buyer } = await storeWithCar();
    const { json } = await draft(browser, draftBody(entry.id, buyer.id));
    const res = await browser.request('PUT', `/sales/${json.id}`, {
      ...draftBody(entry.id, buyer.id),
      price: '50.000',
      payments: [{ method: 'cash', amount: '50.000' }],
    });
    expect(res.status).toBe(200);
    const updated = (await res.json()) as SaleResponse;
    expect(updated).toMatchObject({ price: 5_000_000, paymentsTotal: 5_000_000 });
    expect(updated.payments.map((p) => p.method)).toEqual(['cash']);
  });

  it('confirms: vehicle sold, reservation cleared, history recorded, sale frozen', async () => {
    const { browser, entry, buyer } = await storeWithCar();
    await browser.post(`/stock/${entry.id}/reserve`, { partyId: buyer.id });
    const { json } = await draft(browser, draftBody(entry.id, buyer.id));

    const res = await browser.post(`/sales/${json.id}/confirm`);
    expect(res.status).toBe(200);
    const confirmed = (await res.json()) as SaleResponse;
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.confirmedAt).not.toBeNull();

    const after = await entryOf(browser, entry.id);
    expect(after).toMatchObject({ status: 'sold', reservedParty: null });
    expect(after.events.at(-1)).toMatchObject({
      fromStatus: 'reserved',
      toStatus: 'sold',
      note: 'Venda confirmada',
    });

    const edit = await browser.request('PUT', `/sales/${json.id}`, draftBody(entry.id, buyer.id));
    expect(edit.status).toBe(409);
    expect((await browser.post(`/sales/${json.id}/confirm`)).status).toBe(409);
    // Custos ficam travados depois da venda.
    expect(
      (
        await browser.post(`/stock/${entry.id}/costs`, {
          category: 'other',
          description: 'X',
          amount: '10',
          incurredOn: '2026-11-29',
        })
      ).status,
    ).toBe(409);
  });

  it('refuses to confirm when payments do not match the price or the buyer has no CPF/CNPJ', async () => {
    const { browser, entry, buyer } = await storeWithCar();
    const { json } = await draft(
      browser,
      draftBody(entry.id, buyer.id, { payments: [{ method: 'pix', amount: '1.000' }] }),
    );
    const res = await browser.post(`/sales/${json.id}/confirm`);
    expect(res.status).toBe(422);
    expect(((await res.json()) as ErrorBody).fields?.payments).toEqual([
      'A soma dos pagamentos (R$ 1.000,00) precisa ser igual ao preço (R$ 52.900,00)',
    ]);

    const noDoc = await person(browser, { document: null, name: 'Sem documento' });
    await browser.request('PUT', `/sales/${json.id}`, draftBody(entry.id, noDoc.id));
    const res2 = await browser.post(`/sales/${json.id}/confirm`);
    expect(res2.status).toBe(422);
    expect(((await res2.json()) as ErrorBody).fields?.buyerPartyId).toEqual([
      'Complete o CPF/CNPJ do comprador antes de confirmar a venda',
    ]);
    expect((await entryOf(browser, entry.id)).status).toBe('available');
  });

  it('two confirmations at the same time: only one wins', async () => {
    const { browser, entry, buyer } = await storeWithCar();
    const { json } = await draft(browser, draftBody(entry.id, buyer.id));
    const results = await Promise.all(
      [1, 2, 3].map(() => browser.post(`/sales/${json.id}/confirm`)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    const after = await entryOf(browser, entry.id);
    expect(after.events.filter((e) => e.toStatus === 'sold')).toHaveLength(1);
  });

  it('discarding a draft frees the vehicle for another sale', async () => {
    const { browser, entry, buyer } = await storeWithCar();
    const { json } = await draft(browser, draftBody(entry.id, buyer.id));
    const res = await browser.post(`/sales/${json.id}/cancel`, { reason: 'Cliente desistiu' });
    expect(res.status).toBe(200);
    expect((await res.json()) as SaleResponse).toMatchObject({
      status: 'cancelled',
      cancelReason: 'Cliente desistiu',
    });
    expect((await draft(browser, draftBody(entry.id, buyer.id))).res.status).toBe(201);
  });

  it('cancelling a confirmed sale: only the owner, vehicle back to available', async () => {
    const { browser, entry, buyer, storeId } = await storeWithCar();
    const { json } = await draft(browser, draftBody(entry.id, buyer.id));
    await browser.post(`/sales/${json.id}/confirm`);

    const seller = await sellerUser(storeId);
    const denied = await seller.browser.post(`/sales/${json.id}/cancel`, { reason: 'Engano' });
    expect(denied.status).toBe(403);
    expect(((await denied.json()) as ErrorBody).message).toBe(
      'Só o dono da loja pode cancelar uma venda confirmada',
    );

    const ok = await browser.post(`/sales/${json.id}/cancel`, { reason: 'Financiamento negado' });
    expect(ok.status).toBe(200);
    const after = await entryOf(browser, entry.id);
    expect(after.status).toBe('available');
    expect(after.events.at(-1)).toMatchObject({
      fromStatus: 'sold',
      toStatus: 'available',
      note: 'Venda cancelada: Financiamento negado',
    });
  });

  it('a seller user can draft and confirm, and is recorded as salesperson', async () => {
    const { entry, buyer, storeId } = await storeWithCar();
    const seller = await sellerUser(storeId);
    const { res, json } = await draft(seller.browser, draftBody(entry.id, buyer.id));
    expect(res.status).toBe(201);
    expect(json.salesperson).toEqual({ id: seller.user.id, name: 'Vendedor da Loja' });
    // O vendedor vê o preço, mas não o custo do veículo (nem a margem).
    expect(json.price).toBe(5_290_000);
    expect(json.stockEntry.totalCost).toBeNull();
    expect((await seller.browser.post(`/sales/${json.id}/confirm`)).status).toBe(200);
  });

  it('the owner can register the sale for a salesperson of the store, not for an outsider', async () => {
    const { browser, entry, buyer, storeId } = await storeWithCar();
    const seller = await sellerUser(storeId);
    const ok = await draft(
      browser,
      draftBody(entry.id, buyer.id, { salespersonUserId: seller.user.id }),
    );
    expect(ok.json.salesperson.id).toBe(seller.user.id);
    await browser.post(`/sales/${ok.json.id}/cancel`, { reason: 'Teste' });

    const other = await signedUpOwner(api.baseUrl);
    const bad = await draft(
      browser,
      draftBody(entry.id, buyer.id, { salespersonUserId: other.userId }),
    );
    expect(bad.res.status).toBe(422);
    expect(bad.json.fields?.salespersonUserId).toEqual(['Vendedor não encontrado nesta loja']);
  });

  it('records the external invoice key only on a confirmed sale', async () => {
    const { browser, entry, buyer } = await storeWithCar();
    const { json } = await draft(browser, draftBody(entry.id, buyer.id));
    const key = '52060433009911002506550120000007800267301615';
    expect(
      (await browser.request('PUT', `/sales/${json.id}/invoice`, { externalInvoiceKey: key }))
        .status,
    ).toBe(409);
    await browser.post(`/sales/${json.id}/confirm`);
    const res = await browser.request('PUT', `/sales/${json.id}/invoice`, {
      externalInvoiceKey: key,
    });
    expect(((await res.json()) as SaleResponse).externalInvoiceKey).toBe(key);
  });

  it('validates the body (400) and dates in the future (422)', async () => {
    const { browser, entry, buyer } = await storeWithCar();
    const bad = await draft(browser, draftBody(entry.id, buyer.id, { price: '0' }));
    expect(bad.res.status).toBe(400);
    expect(bad.json.fields?.price).toEqual(['Informe o preço de venda']);

    const future = await draft(browser, draftBody(entry.id, buyer.id, { soldOn: '2099-01-01' }));
    expect(future.res.status).toBe(422);
    expect(future.json.fields?.soldOn).toEqual(['A data da venda não pode ser no futuro']);
  });

  it('lists open sales by default, filters by status and searches by vehicle or buyer', async () => {
    const { browser, entry, buyer } = await storeWithCar();
    const { json: first } = await draft(browser, draftBody(entry.id, buyer.id));
    await browser.post(`/sales/${first.id}/cancel`, { reason: 'Desistiu' });
    const { json: second } = await draft(browser, draftBody(entry.id, buyer.id));

    const open = (await (await browser.get('/sales')).json()) as SaleListResponse;
    expect(open.items.map((s) => s.id)).toEqual([second.id]);
    const cancelled = (await (
      await browser.get('/sales?status=cancelled')
    ).json()) as SaleListResponse;
    expect(cancelled.items.map((s) => s.id)).toEqual([first.id]);
    const byBuyer = (await (
      await browser.get('/sales?status=all&q=comprador')
    ).json()) as SaleListResponse;
    expect(byBuyer.total).toBe(2);
    const byPlate = (await (await browser.get('/sales?q=vnd1a')).json()) as SaleListResponse;
    expect(byPlate.items.map((s) => s.id)).toEqual([second.id]);
  });

  describe('trade-in', () => {
    const tradeVehicle = (overrides: Record<string, unknown> = {}) => ({
      category: 'car',
      chassis: fakeChassis(),
      plate: 'TRC1B23',
      brand: 'Fiat',
      model: 'Uno',
      manufactureYear: 2012,
      modelYear: 2013,
      ...overrides,
    });

    const withTradeIn = (
      entryId: string,
      buyerId: string,
      tradeIn: Record<string, unknown>,
      overrides: Record<string, unknown> = {},
    ) =>
      draftBody(entryId, buyerId, {
        payments: [
          { method: 'trade_in', amount: '20.000,00', tradeIn },
          { method: 'pix', amount: '32.900,00' },
        ],
        ...overrides,
      });

    it('registers the trade-in vehicle in the draft without touching the stock', async () => {
      const { browser, entry, buyer } = await storeWithCar();
      const { res, json } = await draft(
        browser,
        withTradeIn(entry.id, buyer.id, { vehicle: tradeVehicle(), km: 98000 }),
      );
      expect(res.status).toBe(201);
      expect(json.payments[0]).toMatchObject({
        method: 'trade_in',
        amount: 2_000_000,
        tradeIn: {
          vehicle: { brand: 'Fiat', model: 'Uno', plate: 'TRC1B23' },
          km: 98000,
          stockEntryId: null,
        },
      });
      const stock = (await (await browser.get('/stock?status=all')).json()) as StockListResponse;
      expect(stock.total).toBe(1);
    });

    it('on confirm, the trade-in vehicle enters the stock bought from the buyer', async () => {
      const { browser, entry, buyer } = await storeWithCar();
      const { json } = await draft(
        browser,
        withTradeIn(entry.id, buyer.id, { vehicle: tradeVehicle(), km: 98000 }),
      );
      const res = await browser.post(`/sales/${json.id}/confirm`);
      expect(res.status).toBe(200);
      const confirmed = (await res.json()) as SaleResponse;
      const tradeEntryId = confirmed.payments[0]!.tradeIn!.stockEntryId;
      expect(tradeEntryId).not.toBeNull();

      const tradeEntry = await entryOf(browser, tradeEntryId!);
      expect(tradeEntry).toMatchObject({
        status: 'available',
        entryDate: '2026-11-29',
        entryKm: 98000,
        vehicle: { model: 'Uno' },
        acquisition: {
          kind: 'trade_in',
          seller: { id: buyer.id, name: 'Comprador Fictício' },
          sellerFiscalType: 'person',
          acquiredOn: '2026-11-29',
          amount: 2_000_000,
          presumedCreditAmount: null,
          presumedCreditValidated: false,
        },
        totalCost: 2_000_000,
      });
      expect(tradeEntry.events.map((e) => [e.fromStatus, e.toStatus, e.note])).toEqual([
        [null, 'available', 'Recebido na troca'],
      ]);
      expect((await entryOf(browser, entry.id)).status).toBe('sold');
    });

    it('editing the draft keeps the trade-in vehicle by id (no duplicate chassis)', async () => {
      const { browser, entry, buyer } = await storeWithCar();
      const { json } = await draft(
        browser,
        withTradeIn(entry.id, buyer.id, { vehicle: tradeVehicle(), km: 98000 }),
      );
      const vehicleId = json.payments[0]!.tradeIn!.vehicle.id;
      const res = await browser.request(
        'PUT',
        `/sales/${json.id}`,
        withTradeIn(entry.id, buyer.id, { vehicleId, km: 99000 }),
      );
      expect(res.status).toBe(200);
      expect(((await res.json()) as SaleResponse).payments[0]!.tradeIn).toMatchObject({
        vehicle: { id: vehicleId },
        km: 99000,
      });
    });

    it('refuses the sold vehicle itself, a vehicle in stock, the same vehicle twice and a duplicate chassis', async () => {
      const { browser, entry, buyer } = await storeWithCar();
      const self = await draft(
        browser,
        withTradeIn(entry.id, buyer.id, { vehicleId: entry.vehicle.id, km: 0 }),
      );
      expect(self.res.status).toBe(422);
      expect(self.json.fields?.payments).toEqual([
        'O veículo da troca não pode ser o próprio veículo vendido',
      ]);

      // Outro carro já no estoque.
      const supplier = await person(browser);
      const other = (await (
        await browser.post('/stock/purchases', {
          sellerPartyId: supplier.id,
          vehicle: tradeVehicle(),
          acquiredOn: '2026-11-20',
          entryDate: '2026-11-20',
          entryKm: 0,
          amount: 1_000_000,
        })
      ).json()) as StockEntryDetailResponse;
      const inStock = await draft(
        browser,
        withTradeIn(entry.id, buyer.id, { vehicleId: other.vehicle.id, km: 0 }),
      );
      expect(inStock.res.status).toBe(422);
      expect(inStock.json.fields?.payments).toEqual([
        'O veículo da troca já está no estoque da loja',
      ]);

      const v = (await (await browser.post('/vehicles', tradeVehicle())).json()) as { id: string };
      const twice = await draft(
        browser,
        draftBody(entry.id, buyer.id, {
          payments: [
            { method: 'trade_in', amount: '1', tradeIn: { vehicleId: v.id, km: 0 } },
            { method: 'trade_in', amount: '1', tradeIn: { vehicleId: v.id, km: 0 } },
          ],
        }),
      );
      expect(twice.res.status).toBe(422);
      expect(twice.json.fields?.payments).toEqual(['O mesmo veículo aparece duas vezes na troca']);

      const dup = await draft(
        browser,
        withTradeIn(entry.id, buyer.id, {
          vehicle: tradeVehicle({ chassis: other.vehicle.chassis }),
          km: 0,
        }),
      );
      expect(dup.res.status).toBe(409);
      expect(dup.json.message).toBe('Já existe um veículo com este chassi nesta loja');
    });

    it('a company buyer without tax regime can buy, but not trade in a vehicle', async () => {
      const { browser, entry } = await storeWithCar();
      const company = await person(browser, {
        kind: 'company',
        document: await fakeCnpj(),
        name: 'Empresa Sem Regime',
      });
      const { json } = await draft(
        browser,
        withTradeIn(entry.id, company.id, { vehicle: tradeVehicle(), km: 1000 }),
      );
      const res = await browser.post(`/sales/${json.id}/confirm`);
      expect(res.status).toBe(422);
      expect(((await res.json()) as ErrorBody).fields?.buyerPartyId).toEqual([
        'Informe o regime tributário do comprador (PJ): ele vende o veículo da troca',
      ]);
      // Nada mudou no estoque.
      expect((await entryOf(browser, entry.id)).status).toBe('available');

      await browser.request('PUT', `/sales/${json.id}`, draftBody(entry.id, company.id));
      expect((await browser.post(`/sales/${json.id}/confirm`)).status).toBe(200);
    });

    it('if the trade-in vehicle entered the stock after the draft, confirm is refused (409)', async () => {
      const { browser, entry, buyer } = await storeWithCar();
      const v = (await (await browser.post('/vehicles', tradeVehicle())).json()) as { id: string };
      const { json } = await draft(
        browser,
        withTradeIn(entry.id, buyer.id, { vehicleId: v.id, km: 0 }),
      );
      const supplier = await person(browser);
      await browser.post('/stock/purchases', {
        sellerPartyId: supplier.id,
        vehicleId: v.id,
        acquiredOn: '2026-11-20',
        entryDate: '2026-11-20',
        entryKm: 0,
        amount: 1_000_000,
      });
      const res = await browser.post(`/sales/${json.id}/confirm`);
      expect(res.status).toBe(409);
      expect(((await res.json()) as ErrorBody).message).toBe(
        'O veículo da troca já está no estoque da loja',
      );
      expect((await entryOf(browser, entry.id)).status).toBe('available');
    });

    it('a vehicle the store sold before can come back as a trade-in', async () => {
      const first = await storeWithCar();
      const { json: sale1 } = await draft(first.browser, draftBody(first.entry.id, first.buyer.id));
      await first.browser.post(`/sales/${sale1.id}/confirm`);

      // Mesmo carro volta na troca de uma segunda venda.
      const supplier = await person(first.browser);
      const second = (await (
        await first.browser.post('/stock/purchases', {
          sellerPartyId: supplier.id,
          vehicle: tradeVehicle(),
          acquiredOn: '2026-11-20',
          entryDate: '2026-11-20',
          entryKm: 0,
          amount: 3_000_000,
        })
      ).json()) as StockEntryDetailResponse;
      const { json: sale2 } = await draft(
        first.browser,
        withTradeIn(second.id, first.buyer.id, { vehicleId: first.entry.vehicle.id, km: 60000 }),
      );
      const res = await first.browser.post(`/sales/${sale2.id}/confirm`);
      expect(res.status).toBe(200);
      const back = (await res.json()) as SaleResponse;
      const backEntry = await entryOf(first.browser, back.payments[0]!.tradeIn!.stockEntryId!);
      expect(backEntry).toMatchObject({ status: 'available', entryKm: 60000 });
    });

    it('a confirmed sale with trade-in cannot be cancelled in milestone 1 (409)', async () => {
      const { browser, entry, buyer } = await storeWithCar();
      const { json } = await draft(
        browser,
        withTradeIn(entry.id, buyer.id, { vehicle: tradeVehicle(), km: 98000 }),
      );
      await browser.post(`/sales/${json.id}/confirm`);
      const res = await browser.post(`/sales/${json.id}/cancel`, { reason: 'Desistiu' });
      expect(res.status).toBe(409);
      expect(((await res.json()) as ErrorBody).message).toBe(
        'Venda com veículo na troca não pode ser cancelada por aqui; fale com o contador',
      );
    });
  });

  describe('isolation between stores', () => {
    it('store B cannot see, edit, confirm or cancel store A sales, nor sell A vehicles', async () => {
      const a = await storeWithCar();
      const { json: saleA } = await draft(a.browser, draftBody(a.entry.id, a.buyer.id));
      const b = await signedUpOwner(api.baseUrl);
      const buyerB = await person(b.browser);

      const list = (await (await b.browser.get('/sales?status=all')).json()) as SaleListResponse;
      expect(list).toMatchObject({ items: [], total: 0 });
      expect((await b.browser.get(`/sales/${saleA.id}`)).status).toBe(404);
      expect(
        (await b.browser.request('PUT', `/sales/${saleA.id}`, draftBody(a.entry.id, buyerB.id)))
          .status,
      ).toBe(404);
      expect((await b.browser.post(`/sales/${saleA.id}/confirm`)).status).toBe(404);
      expect(
        (await b.browser.post(`/sales/${saleA.id}/cancel`, { reason: 'Invasão' })).status,
      ).toBe(404);

      const sellA = await draft(b.browser, draftBody(a.entry.id, buyerB.id));
      expect(sellA.res.status).toBe(422);
      expect(sellA.json.fields?.stockEntryId).toEqual(['Veículo não encontrado no estoque']);

      const [row] = await admin.select().from(sales).where(eq(sales.id, saleA.id));
      expect(row!.status).toBe('draft');
      const [entryRow] = await admin
        .select()
        .from(stockEntries)
        .where(eq(stockEntries.id, a.entry.id));
      expect(entryRow!.status).toBe('available');
    });
  });

  it('requires login', async () => {
    expect((await fetch(`${api.baseUrl}/sales`)).status).toBe(401);
  });
});
