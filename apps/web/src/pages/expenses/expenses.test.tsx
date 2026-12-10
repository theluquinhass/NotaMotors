import type { ExpenseMonthResponse, ExpenseResponse } from '@notamotors/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { todayIso } from '../../format';
import { fakeMe, mockApi, renderApp } from '../../test/render-app';

afterEach(() => {
  vi.unstubAllGlobals();
});

const ME = { 'GET /auth/me': { status: 200, body: fakeMe() } };
const MONTH = '2026-11';

// Dados fictícios.
function expense(overrides: Partial<ExpenseResponse> = {}): ExpenseResponse {
  return {
    id: '01a21cdf-0000-7000-8000-000000000051',
    category: 'rent',
    description: 'Aluguel do galpão',
    amount: 350_000,
    month: MONTH,
    notes: null,
    createdAt: '2026-11-02T00:00:00.000Z',
    updatedAt: '2026-11-02T00:00:00.000Z',
    ...overrides,
  };
}

const monthOf = (items: ExpenseResponse[], month = MONTH): ExpenseMonthResponse => ({
  month,
  items,
  total: items.reduce((sum, e) => sum + e.amount, 0),
});

function fill(label: string, value: string) {
  const el = screen.getByLabelText(label);
  fireEvent.input(el, { target: { value } });
  fireEvent.change(el, { target: { value } });
}

describe('expenses page', () => {
  it('lists the month with its total', async () => {
    mockApi({
      ...ME,
      [`GET /expenses?month=${MONTH}`]: {
        status: 200,
        body: monthOf([
          expense(),
          expense({
            id: 'e2',
            category: 'payroll',
            description: 'Salários',
            amount: 800_050,
            notes: 'Dois funcionários',
          }),
        ]),
      },
    });
    renderApp(`/app/despesas?mes=${MONTH}`);
    expect(await screen.findByRole('heading', { name: 'novembro de 2026' })).toBeTruthy();
    const list = await screen.findByRole('list', { name: 'Despesas do mês' });
    expect(within(list).getByText('Aluguel do galpão')).toBeTruthy();
    expect(within(list).getByText('Salários e encargos · Dois funcionários')).toBeTruthy();
    expect(screen.getByText('R$ 11.500,50')).toBeTruthy();
  });

  it('adds an expense in the month of the page, in cents', async () => {
    const calls = mockApi({
      ...ME,
      [`GET /expenses?month=${MONTH}`]: { status: 200, body: monthOf([]) },
      'POST /expenses': { status: 201, body: expense() },
    });
    renderApp(`/app/despesas?mes=${MONTH}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Adicionar despesa' }));
    fill('Categoria', 'rent');
    fill('Descrição', 'Aluguel do galpão');
    fill('Valor (R$)', '3.500,00');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar despesa' }));

    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /expenses')?.body).toEqual({
        category: 'rent',
        description: 'Aluguel do galpão',
        amount: 350_000,
        month: MONTH,
        notes: null,
      }),
    );
  });

  it('validates before calling the API', async () => {
    const calls = mockApi({
      ...ME,
      [`GET /expenses?month=${MONTH}`]: { status: 200, body: monthOf([]) },
    });
    renderApp(`/app/despesas?mes=${MONTH}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Adicionar despesa' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar despesa' }));
    expect(await screen.findByText('Escolha a categoria')).toBeTruthy();
    expect(screen.getByText('Descreva a despesa')).toBeTruthy();
    expect(screen.getByText('Informe o valor')).toBeTruthy();
    expect(calls.some((c) => c.key === 'POST /expenses')).toBe(false);
  });

  it('edits with the current values and deletes only after confirming', async () => {
    const e = expense();
    const calls = mockApi({
      ...ME,
      [`GET /expenses?month=${MONTH}`]: { status: 200, body: monthOf([e]) },
      [`PUT /expenses/${e.id}`]: { status: 200, body: e },
      [`DELETE /expenses/${e.id}`]: { status: 204, body: null },
    });
    renderApp(`/app/despesas?mes=${MONTH}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Aluguel do galpão' }));
    expect((screen.getByLabelText('Valor (R$)') as HTMLInputElement).value).toBe('3.500,00');
    fill('Valor (R$)', '3.700,00');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar despesa' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === `PUT /expenses/${e.id}`)?.body).toMatchObject({
        amount: 370_000,
        month: MONTH,
      }),
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Excluir Aluguel do galpão' }));
    expect(calls.some((c) => c.key.startsWith('DELETE'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar exclusão' }));
    await waitFor(() => expect(calls.some((c) => c.key === `DELETE /expenses/${e.id}`)).toBe(true));
  });

  it('copies from the previous month when the month is empty', async () => {
    const copied = monthOf([expense()]);
    const calls = mockApi({
      ...ME,
      [`GET /expenses?month=${MONTH}`]: { status: 200, body: monthOf([]) },
      'POST /expenses/copy-previous-month': { status: 201, body: copied },
    });
    renderApp(`/app/despesas?mes=${MONTH}`);
    expect(await screen.findByText('Nenhuma despesa lançada em novembro de 2026.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copiar do mês anterior' }));
    expect(await screen.findByText('Aluguel do galpão')).toBeTruthy();
    expect(calls.find((c) => c.key === 'POST /expenses/copy-previous-month')?.body).toEqual({
      month: MONTH,
    });
  });

  it('shows why the copy failed', async () => {
    mockApi({
      ...ME,
      [`GET /expenses?month=${MONTH}`]: { status: 200, body: monthOf([]) },
      'POST /expenses/copy-previous-month': {
        status: 422,
        body: { message: 'O mês anterior não tem despesas para copiar' },
      },
    });
    renderApp(`/app/despesas?mes=${MONTH}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Copiar do mês anterior' }));
    expect(await screen.findByText('O mês anterior não tem despesas para copiar')).toBeTruthy();
  });

  it('moves between months and cannot go past the current one', async () => {
    const current = todayIso().slice(0, 7);
    const calls = mockApi({
      ...ME,
      [`GET /expenses?month=${current}`]: { status: 200, body: monthOf([], current) },
    });
    renderApp('/app/despesas');
    await screen.findByRole('button', { name: 'Adicionar despesa' });
    expect(
      (screen.getByRole('button', { name: 'Próximo mês' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.key.startsWith('GET /expenses?month=') && !c.key.endsWith(current)),
      ).toBe(true),
    );
  });

  it('is in the menu for the owner only; a seller gets an explanation', async () => {
    mockApi({ ...ME, 'GET /expenses?month=2026-11': { status: 200, body: monthOf([]) } });
    renderApp(`/app/despesas?mes=${MONTH}`);
    expect(await screen.findByRole('link', { name: 'Despesas' })).toBeTruthy();
  });

  it('a seller does not see the menu item nor the expenses', async () => {
    const calls = mockApi({
      'GET /auth/me': { status: 200, body: { ...fakeMe(), role: 'seller' } },
    });
    renderApp('/app/despesas');
    expect(await screen.findByText('Só o dono da loja vê e lança as despesas.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Despesas' })).toBeNull();
    expect(calls.some((c) => c.key.startsWith('GET /expenses'))).toBe(false);
  });
});
