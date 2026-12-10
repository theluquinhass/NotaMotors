import { shiftMonth, type ExpenseMonthResponse, type ExpenseResponse } from '@notamotors/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { invitedSeller, signedUpOwner, startApi, type TestApi } from '../../test/http.js';

interface ErrorBody {
  message: string;
  fields?: Record<string, string[]>;
}

/** Mês atual em São Paulo ("AAAA-MM"). */
const thisMonth = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' })
  .format(new Date())
  .slice(0, 7);
const lastMonth = shiftMonth(thisMonth, -1);

describe('store expenses', () => {
  let api: TestApi;

  beforeAll(async () => {
    api = await startApi();
  });

  afterAll(async () => {
    await api.close();
  });

  type Browser = Awaited<ReturnType<typeof signedUpOwner>>['browser'];

  // Dados fictícios.
  const expense = (overrides: Record<string, unknown> = {}) => ({
    category: 'rent',
    description: 'Aluguel do galpão',
    amount: '3.500,00',
    month: thisMonth,
    ...overrides,
  });

  async function add(browser: Browser, body: unknown) {
    const res = await browser.post('/expenses', body);
    return { res, json: (await res.json()) as ExpenseResponse & ErrorBody };
  }

  async function month(browser: Browser, m?: string) {
    const res = await browser.get(`/expenses${m ? `?month=${m}` : ''}`);
    return { res, json: (await res.json()) as ExpenseMonthResponse & ErrorBody };
  }

  it('adds expenses and lists the month with its total (default: this month)', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    const { res, json } = await add(browser, expense({ notes: 'Contrato até 2027' }));
    expect(res.status).toBe(201);
    expect(json).toMatchObject({
      category: 'rent',
      description: 'Aluguel do galpão',
      amount: 350_000,
      month: thisMonth,
      notes: 'Contrato até 2027',
    });
    await add(
      browser,
      expense({ category: 'payroll', description: 'Salários', amount: '8.000,50' }),
    );
    await add(browser, expense({ amount: '100', month: lastMonth }));

    const current = await month(browser);
    expect(current.json.month).toBe(thisMonth);
    expect(current.json.items.map((e) => e.description)).toEqual(['Aluguel do galpão', 'Salários']);
    expect(current.json.total).toBe(1_150_050);
    expect((await month(browser, lastMonth)).json.total).toBe(10_000);
  });

  it('edits and deletes an expense', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    const { json: created } = await add(browser, expense());
    const edited = await browser.request(
      'PUT',
      `/expenses/${created.id}`,
      expense({ description: 'Aluguel reajustado', amount: '3.700,00' }),
    );
    expect(edited.status).toBe(200);
    expect(await edited.json()).toMatchObject({
      description: 'Aluguel reajustado',
      amount: 370_000,
    });

    expect((await browser.request('DELETE', `/expenses/${created.id}`)).status).toBe(204);
    expect((await month(browser)).json.items).toEqual([]);
    expect((await browser.request('DELETE', `/expenses/${created.id}`)).status).toBe(404);
  });

  it('validates: 400 for the body and the month, 422 for a future month', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    const bad = await add(browser, { category: 'x', description: '', amount: '0', month: '2026' });
    expect(bad.res.status).toBe(400);
    expect(Object.keys(bad.json.fields ?? {}).sort()).toEqual([
      'amount',
      'category',
      'description',
      'month',
    ]);
    expect((await month(browser, '2026-13')).res.status).toBe(400);

    const future = await add(browser, expense({ month: shiftMonth(thisMonth, 1) }));
    expect(future.res.status).toBe(422);
    expect(future.json.fields?.month).toEqual(['O mês não pode ser no futuro']);
  });

  describe('copy from the previous month', () => {
    it('copies description, category and amount into an empty month', async () => {
      const { browser } = await signedUpOwner(api.baseUrl);
      await add(browser, expense({ month: lastMonth }));
      await add(
        browser,
        expense({ category: 'utilities', description: 'Luz', amount: '420,00', month: lastMonth }),
      );

      const res = await browser.post('/expenses/copy-previous-month', { month: thisMonth });
      expect(res.status).toBe(201);
      const json = (await res.json()) as ExpenseMonthResponse;
      expect(json.items.map((e) => [e.category, e.description, e.amount, e.month])).toEqual([
        ['rent', 'Aluguel do galpão', 350_000, thisMonth],
        ['utilities', 'Luz', 42_000, thisMonth],
      ]);
      expect(json.total).toBe(392_000);
      // O mês anterior continua igual.
      expect((await month(browser, lastMonth)).json.items).toHaveLength(2);
    });

    it('refuses a month that already has expenses (409) and an empty previous month (422)', async () => {
      const { browser } = await signedUpOwner(api.baseUrl);
      const empty = await browser.post('/expenses/copy-previous-month', { month: thisMonth });
      expect(empty.status).toBe(422);
      expect(((await empty.json()) as ErrorBody).message).toBe(
        'O mês anterior não tem despesas para copiar',
      );

      await add(browser, expense({ month: lastMonth }));
      await add(browser, expense());
      const busy = await browser.post('/expenses/copy-previous-month', { month: thisMonth });
      expect(busy.status).toBe(409);
      expect(((await busy.json()) as ErrorBody).message).toBe(
        'Este mês já tem despesas: a cópia só funciona num mês vazio',
      );
    });

    it('two copies at the same time copy only once', async () => {
      const { browser } = await signedUpOwner(api.baseUrl);
      await add(browser, expense({ month: lastMonth }));
      const results = await Promise.all([
        browser.post('/expenses/copy-previous-month', { month: thisMonth }),
        browser.post('/expenses/copy-previous-month', { month: thisMonth }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect((await month(browser)).json.items).toHaveLength(1);
    });
  });

  it('a seller cannot see or add expenses (403)', async () => {
    const owner = await signedUpOwner(api.baseUrl);
    const { json: created } = await add(owner.browser, expense());
    const { browser } = await invitedSeller(api.baseUrl, owner.browser);

    const list = await month(browser);
    expect(list.res.status).toBe(403);
    expect(list.json.message).toBe('Só o dono da loja pode ver as despesas');
    expect((await add(browser, expense())).res.status).toBe(403);
    expect((await browser.request('PUT', `/expenses/${created.id}`, expense())).status).toBe(403);
    expect((await browser.request('DELETE', `/expenses/${created.id}`)).status).toBe(403);
    expect((await browser.post('/expenses/copy-previous-month', { month: thisMonth })).status).toBe(
      403,
    );
  });

  it('store B cannot see, edit or delete store A expenses (404)', async () => {
    const a = await signedUpOwner(api.baseUrl);
    const { json: created } = await add(a.browser, expense());
    const b = await signedUpOwner(api.baseUrl);

    expect((await month(b.browser)).json).toMatchObject({ items: [], total: 0 });
    expect((await b.browser.request('PUT', `/expenses/${created.id}`, expense())).status).toBe(404);
    expect((await b.browser.request('DELETE', `/expenses/${created.id}`)).status).toBe(404);
    expect((await month(a.browser)).json.items).toHaveLength(1);
  });

  it('requires login', async () => {
    expect((await fetch(`${api.baseUrl}/expenses`)).status).toBe(401);
  });
});
