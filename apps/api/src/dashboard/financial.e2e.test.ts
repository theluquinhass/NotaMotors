import {
  shiftMonth,
  type FinancialSummaryResponse,
  type PartyResponse,
  type SaleResponse,
  type StockEntryDetailResponse,
} from '@notamotors/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fakeChassis,
  fakeCpf,
  invitedSeller,
  signedUpOwner,
  startApi,
  type TestApi,
} from '../../test/http.js';

/** Hoje em São Paulo (AAAA-MM-DD): as datas dos testes caem sempre no mês atual. */
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(
  new Date(),
);

describe('financial summary (dashboard)', () => {
  let api: TestApi;

  beforeAll(async () => {
    api = await startApi();
  });

  afterAll(async () => {
    await api.close();
  });

  type Browser = Awaited<ReturnType<typeof signedUpOwner>>['browser'];

  // Dados fictícios.
  async function person(browser: Browser) {
    return (await (
      await browser.post('/parties', {
        kind: 'person',
        document: await fakeCpf(),
        name: 'Pessoa Fictícia',
      })
    ).json()) as PartyResponse;
  }

  async function buy(browser: Browser, sellerId: string, amount: string, askingPrice?: string) {
    return (await (
      await browser.post('/stock/purchases', {
        sellerPartyId: sellerId,
        vehicle: {
          category: 'car',
          chassis: fakeChassis(),
          brand: 'Fiat',
          model: 'Uno',
          manufactureYear: 2015,
          modelYear: 2015,
        },
        acquiredOn: today,
        entryDate: today,
        entryKm: 0,
        amount,
        askingPrice,
      })
    ).json()) as StockEntryDetailResponse;
  }

  async function sell(browser: Browser, entryId: string, buyerId: string, price: string) {
    return (await (
      await browser.post('/sales', {
        stockEntryId: entryId,
        buyerPartyId: buyerId,
        soldOn: today,
        price,
        payments: [{ method: 'pix', amount: price }],
      })
    ).json()) as SaleResponse;
  }

  const summary = async (browser: Browser, query = '') =>
    (await (await browser.get(`/dashboard/financial${query}`)).json()) as FinancialSummaryResponse;

  it('computes revenue, gross profit, purchases, preparation costs and stock to the cent', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    const seller = await person(browser);
    const buyer = await person(browser);

    const sold = await buy(browser, seller.id, '40.000,00');
    await browser.post(`/stock/${sold.id}/costs`, {
      category: 'mechanical',
      description: 'Revisão',
      amount: '1.000,50',
      incurredOn: today,
    });
    await buy(browser, seller.id, '30.000,00', '35.000,00');
    const sale = await sell(browser, sold.id, buyer.id, '50.000,00');
    await browser.post(`/sales/${sale.id}/confirm`);
    // Despesas fixas: 2 no mês atual e 1 no anterior (fora de "Este mês").
    const month = today.slice(0, 7);
    const expense = (amount: string, m = month) =>
      browser.post('/expenses', { category: 'rent', description: 'Aluguel', amount, month: m });
    await expense('3.000,00');
    await expense('499,95');
    await expense('1.000,00', shiftMonth(month, -1));

    const s = await summary(browser);
    expect(s.period).toMatchObject({ key: 'month', to: today });
    expect(s.sales).toEqual({
      count: 1,
      revenue: 5_000_000,
      cost: 4_100_050,
      grossProfit: 899_950,
      averageTicket: 5_000_000,
    });
    expect(s.purchases).toEqual({ count: 2, amount: 7_000_000 });
    expect(s.preparationCosts).toBe(100_050);
    expect(s.expenses).toBe(349_995);
    expect(s.netProfit).toBe(899_950 - 349_995);
    expect(s.stock).toEqual({
      count: 1,
      capital: 3_000_000,
      pricedCount: 1,
      potentialProfit: 500_000,
    });
    expect(s.monthly).toHaveLength(6);
    expect(s.monthly.at(-1)).toEqual({
      month,
      revenue: 5_000_000,
      grossProfit: 899_950,
      expenses: 349_995,
      netProfit: 549_955,
    });
    expect(s.monthly.at(-2)).toMatchObject({ expenses: 100_000, netProfit: -100_000 });
    expect((await summary(browser, '?period=year')).expenses).toBe(
      // "Este ano" inclui o mês anterior só se ele for do mesmo ano.
      month.endsWith('-01') ? 349_995 : 449_995,
    );
  });

  it('drafts and cancelled sales do not count; a cancelled confirmed sale leaves the numbers', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    const seller = await person(browser);
    const buyer = await person(browser);
    const a = await buy(browser, seller.id, '10.000,00');
    const b = await buy(browser, seller.id, '10.000,00');
    await sell(browser, a.id, buyer.id, '12.000,00'); // rascunho
    const confirmed = await sell(browser, b.id, buyer.id, '15.000,00');
    await browser.post(`/sales/${confirmed.id}/confirm`);
    await browser.post(`/sales/${confirmed.id}/cancel`, { reason: 'Teste' });

    const s = await summary(browser);
    expect(s.sales).toMatchObject({ count: 0, revenue: 0, grossProfit: 0, averageTicket: null });
    expect(s.stock.count).toBe(2);
  });

  it('accepts the other periods and falls back to this month for an unknown one', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    for (const period of ['last_month', 'last_90_days', 'year'] as const) {
      const s = await summary(browser, `?period=${period}`);
      expect(s.period.key).toBe(period);
      expect(s.period.from <= s.period.to).toBe(true);
    }
    expect((await summary(browser, '?period=qualquer')).period.key).toBe('month');
  });

  it('a seller cannot see the financial results (403)', async () => {
    const owner = await signedUpOwner(api.baseUrl);
    const { browser } = await invitedSeller(api.baseUrl, owner.browser);
    const res = await browser.get('/dashboard/financial');
    expect(res.status).toBe(403);
    expect(((await res.json()) as { message: string }).message).toBe(
      'Só o dono da loja pode ver os resultados financeiros',
    );
  });

  describe('isolation between stores', () => {
    it('store B numbers never include store A sales, purchases or stock', async () => {
      const a = await signedUpOwner(api.baseUrl);
      const seller = await person(a.browser);
      const buyer = await person(a.browser);
      const entry = await buy(a.browser, seller.id, '20.000,00', '25.000,00');
      await buy(a.browser, seller.id, '5.000,00');
      const sale = await sell(a.browser, entry.id, buyer.id, '24.000,00');
      await a.browser.post(`/sales/${sale.id}/confirm`);
      await a.browser.post('/expenses', {
        category: 'rent',
        description: 'Aluguel',
        amount: '2.000,00',
        month: today.slice(0, 7),
      });

      const b = await signedUpOwner(api.baseUrl);
      const s = await summary(b.browser);
      expect(s.sales.count).toBe(0);
      expect(s.purchases).toEqual({ count: 0, amount: 0 });
      expect(s.stock).toEqual({ count: 0, capital: 0, pricedCount: 0, potentialProfit: 0 });
      expect(s.monthly.every((m) => m.revenue === 0)).toBe(true);
      expect(s.expenses).toBe(0);
    });
  });

  it('requires login', async () => {
    expect((await fetch(`${api.baseUrl}/dashboard/financial`)).status).toBe(401);
  });
});
