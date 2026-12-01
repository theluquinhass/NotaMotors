import { screen } from '@testing-library/react';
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

const LISTS = {
  'GET /stores/current': { status: 200, body: STORE },
  'GET /stock?status=open&q=&page=1': page(12, [entry]),
  'GET /stock?status=reserved&q=&page=1': page(3),
  'GET /sales?status=draft&q=&page=1': page(2),
  'GET /sales?status=confirmed&q=&page=1': page(7),
};

describe('dashboard', () => {
  it('shows the numbers of the store and the vehicles in stock', async () => {
    mockApi({ 'GET /auth/me': { status: 200, body: fakeMe() }, ...LISTS });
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

  it('a seller sees no purchase entry shortcut nor the fiscal notice', async () => {
    mockApi({ 'GET /auth/me': { status: 200, body: { ...fakeMe(), role: 'seller' } }, ...LISTS });
    renderApp('/app');
    expect(await screen.findByRole('link', { name: 'Nova venda' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Entrada por compra' })).toBeNull();
    expect(screen.queryByText(/Para emitir nota fiscal/)).toBeNull();
  });
});
