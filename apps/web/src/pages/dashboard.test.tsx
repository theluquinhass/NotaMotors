import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeMe, mockApi, renderApp, STORE } from '../test/render-app';

afterEach(() => {
  vi.unstubAllGlobals();
});

const page = (total: number, items: unknown[] = []) => ({
  status: 200,
  body: { items, total, page: 1, pageSize: 20 },
});

// Dados fictícios.
const entry = {
  id: '01a21cdf-0000-7000-8000-000000000021',
  status: 'available',
  entryDate: '2026-11-21',
  entryKm: 52000,
  askingPrice: 5_290_000,
  reservedParty: null,
  reservedUntil: null,
  vehicle: {
    id: 'v1',
    category: 'car',
    chassis: '9BWZZZ377VT004251',
    renavam: null,
    plate: 'ABC1234',
    brand: 'Volkswagen',
    model: 'Gol',
    version: null,
    manufactureYear: 2019,
    modelYear: 2020,
    color: null,
    fuel: null,
    notes: null,
    createdAt: '2026-11-21T00:00:00.000Z',
    updatedAt: '2026-11-21T00:00:00.000Z',
  },
  acquisition: null,
  preparationTotal: null,
  totalCost: null,
  createdAt: '2026-11-21T00:00:00.000Z',
  updatedAt: '2026-11-21T00:00:00.000Z',
};

const months = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
const financial = (period: string, revenue: number) => ({
  status: 200,
  body: {
    period: { key: period, from: '2026-12-01', to: '2026-12-01' },
    sales: {
      count: 2,
      revenue,
      cost: 8_500_000,
      grossProfit: revenue - 8_500_000,
      averageTicket: revenue / 2,
    },
    purchases: { count: 3, amount: 12_000_000 },
    preparationCosts: 250_050,
    expenses: 600_000,
    netProfit: revenue - 8_500_000 - 600_000,
    stock: { count: 4, capital: 20_000_000, pricedCount: 3, potentialProfit: 2_100_000 },
    monthly: months.map((month, i) => ({
      month,
      revenue: i === 5 ? revenue : 0,
      grossProfit: i === 5 ? revenue - 8_500_000 : 0,
      expenses: 600_000,
      netProfit: i === 5 ? revenue - 8_500_000 - 600_000 : -600_000,
    })),
  },
});

const LISTS = {
  'GET /stores/current': { status: 200, body: STORE },
  'GET /stock?status=open&q=&page=1': page(12, [entry]),
  'GET /stock?status=reserved&q=&page=1': page(3),
  'GET /sales?status=draft&q=&page=1': page(2),
  'GET /sales?status=confirmed&q=&page=1': page(7),
};

describe('dashboard', () => {
  it('shows the numbers of the store and the vehicles in stock', async () => {
    mockApi({
      'GET /auth/me': { status: 200, body: fakeMe() },
      ...LISTS,
      'GET /dashboard/financial?period=month': financial('month', 10_000_000),
    });
    renderApp('/app');
    expect(await screen.findByRole('heading', { name: 'Olá, Maria' })).toBeTruthy();
    const stat = async (label: string) =>
      (await screen.findByRole('link', { name: new RegExp(label) })).textContent;
    expect(await stat('Veículos em estoque')).toContain('12');
    expect(await stat('Reservados')).toContain('3');
    expect(await stat('Vendas em rascunho')).toContain('2');
    expect(await stat('Vendas confirmadas')).toContain('7');
    expect(await screen.findByText('Volkswagen Gol')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Entrada por compra' })).toBeTruthy();
  });

  it('a seller sees no purchase entry shortcut, no fiscal notice and no money results', async () => {
    const calls = mockApi({
      'GET /auth/me': { status: 200, body: { ...fakeMe(), role: 'seller' } },
      ...LISTS,
    });
    renderApp('/app');
    expect(await screen.findByRole('link', { name: 'Nova venda' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Entrada por compra' })).toBeNull();
    expect(screen.queryByText(/Para emitir nota fiscal/)).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Resultados' })).toBeNull();
    expect(calls.some((c) => c.key.startsWith('GET /dashboard/financial'))).toBe(false);
  });

  it('the owner sees revenue, gross profit and margin, and can change the period', async () => {
    const calls = mockApi({
      'GET /auth/me': { status: 200, body: fakeMe() },
      ...LISTS,
      'GET /dashboard/financial?period=month': financial('month', 10_000_000),
      'GET /dashboard/financial?period=last_month': financial('last_month', 12_000_000),
    });
    renderApp('/app');
    expect(await screen.findByRole('heading', { name: 'Resultados' })).toBeTruthy();
    // Lucro bruto 100.000 − 85.000: aparece no cartão e na tabela do gráfico.
    expect((await screen.findAllByText('R$ 15.000,00')).length).toBeGreaterThan(0);
    expect(screen.getByText('Margem de 15%')).toBeTruthy();
    expect(screen.getByText('R$ 2.500,50')).toBeTruthy(); // despesas de preparação
    expect(screen.getByText('R$ 21.000,00')).toBeTruthy(); // lucro potencial do estoque
    // Despesas fixas 6.000 → lucro líquido 15.000 − 6.000 = 9.000 (margem de 9%).
    expect(screen.getAllByText('R$ 6.000,00').length).toBeGreaterThan(0);
    expect((await screen.findAllByText('R$ 9.000,00')).length).toBeGreaterThan(0);
    expect(screen.getByText('Margem de 9%')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Lançar despesas fixas' })).toBeTruthy();
    expect(
      screen.getByRole('img', { name: /Faturamento, lucro bruto e lucro líquido/ }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('link', { name: 'Mês passado' }));
    expect((await screen.findAllByText('R$ 35.000,00')).length).toBeGreaterThan(0); // 120.000 − 85.000
    await waitFor(() =>
      expect(calls.some((c) => c.key === 'GET /dashboard/financial?period=last_month')).toBe(true),
    );
  });
});
