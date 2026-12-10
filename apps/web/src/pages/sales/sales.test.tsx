import type {
  PartyListResponse,
  SaleListResponse,
  SaleResponse,
  StockEntryDetailResponse,
  VehicleListResponse,
} from '@notamotors/shared';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeMe, mockApi, renderApp } from '../../test/render-app';

afterEach(() => {
  vi.unstubAllGlobals();
});

const TEAM = {
  'GET /team': {
    status: 200,
    body: {
      members: [
        {
          userId: 'u1',
          name: 'Maria Teste',
          email: 'maria@exemplo.test',
          role: 'owner',
          active: true,
          joinedAt: '2026-11-20T00:00:00.000Z',
        },
        {
          userId: '01a21cdf-0000-7000-8000-000000000061',
          name: 'João Vendedor',
          email: 'joao@exemplo.test',
          role: 'seller',
          active: true,
          joinedAt: '2026-11-25T00:00:00.000Z',
        },
      ],
      invites: [],
    },
  },
};
const ME = { 'GET /auth/me': { status: 200, body: fakeMe() }, ...TEAM };
const SALE_ID = '01a21cdf-0000-7000-8000-000000000051';
const ENTRY_ID = '01a21cdf-0000-7000-8000-000000000021';
const BUYER_ID = '01a21cdf-0000-7000-8000-000000000002';
const OTHER_ID = '01a21cdf-0000-7000-8000-000000000003';
const TRADE_VEHICLE_ID = '01a21cdf-0000-7000-8000-000000000012';

// Dados fictícios.
const vehicle = {
  id: '01a21cdf-0000-7000-8000-000000000011',
  category: 'car' as const,
  brand: 'Volkswagen',
  model: 'Gol',
  version: '1.0 MPI',
  plate: 'ABC1234',
  manufactureYear: 2019,
  modelYear: 2020,
};

function sale(overrides: Partial<SaleResponse> = {}): SaleResponse {
  return {
    id: SALE_ID,
    status: 'draft',
    stockEntry: { id: ENTRY_ID, status: 'available', totalCost: 4_585_050, reservedParty: null },
    vehicle,
    buyer: { id: BUYER_ID, name: 'Comprador Fictício' },
    salesperson: { id: 'u1', name: 'Maria Teste' },
    soldOn: '2026-11-29',
    price: 5_290_000,
    payments: [
      { id: 'p1', method: 'pix', amount: 1_000_000, tradeIn: null, notes: null },
      {
        id: 'p2',
        method: 'financing',
        amount: 4_290_000,
        tradeIn: null,
        notes: 'Banco fictício',
      },
    ],
    paymentsTotal: 5_290_000,
    externalInvoiceKey: null,
    confirmedAt: null,
    cancelledAt: null,
    cancelReason: null,
    notes: null,
    createdAt: '2026-11-29T00:00:00.000Z',
    updatedAt: '2026-11-29T00:00:00.000Z',
    ...overrides,
  };
}

function stockEntry(overrides: Partial<StockEntryDetailResponse> = {}): StockEntryDetailResponse {
  return {
    id: ENTRY_ID,
    status: 'available',
    entryDate: '2026-11-21',
    entryKm: 52000,
    askingPrice: 5_290_000,
    reservedParty: null,
    reservedUntil: null,
    vehicle: {
      ...vehicle,
      category: 'car',
      chassis: '9BWZZZ377VT004251',
      renavam: null,
      color: null,
      fuel: null,
      notes: null,
      createdAt: '2026-11-21T00:00:00.000Z',
      updatedAt: '2026-11-21T00:00:00.000Z',
    },
    acquisition: null,
    costs: [],
    preparationTotal: 0,
    totalCost: 4_585_050,
    events: [],
    createdAt: '2026-11-21T00:00:00.000Z',
    updatedAt: '2026-11-21T00:00:00.000Z',
    ...overrides,
  };
}

const people = (id: string, name: string): PartyListResponse => ({
  items: [
    {
      id,
      kind: 'person',
      document: '52998224725',
      name,
      tradeName: null,
      isMei: false,
      companyTaxRegime: null,
      stateRegistration: null,
      email: null,
      phone: null,
      postalCode: null,
      street: null,
      number: null,
      complement: null,
      district: null,
      city: null,
      cityIbgeCode: null,
      uf: null,
      notes: null,
      createdAt: '2026-11-20T00:00:00.000Z',
      updatedAt: '2026-11-20T00:00:00.000Z',
    },
  ],
  total: 1,
  page: 1,
  pageSize: 20,
});

const list = (items: SaleResponse[]): SaleListResponse => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 20,
});

function fill(label: string | RegExp, value: string) {
  const el = screen.getByLabelText(label);
  fireEvent.input(el, { target: { value } });
  fireEvent.change(el, { target: { value } });
}

async function pickBuyer(name = 'Comprador Fictício') {
  fireEvent.change(screen.getByLabelText('Quem comprou'), { target: { value: 'comp' } });
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(name) }));
}

const postBody = (calls: { key: string; body: unknown }[], key: string) =>
  calls.find((c) => c.key === key)?.body as Record<string, unknown>;

describe('sales list', () => {
  it('shows open sales with status, plate, buyer, date and price', async () => {
    mockApi({
      ...ME,
      'GET /sales?status=open&q=&page=1': {
        status: 200,
        body: list([sale(), sale({ id: 's2', status: 'confirmed' })]),
      },
    });
    renderApp('/app/vendas');
    expect(await screen.findAllByText('Volkswagen Gol 1.0 MPI')).toHaveLength(2);
    expect(screen.getAllByText('ABC-1234 · Comprador Fictício · 29/11/2026')).toHaveLength(2);
    expect(screen.getByText('Rascunho')).toBeTruthy();
    expect(screen.getByText('Confirmada')).toBeTruthy();
  });

  it('is linked from the main menu and filters through the URL', async () => {
    mockApi({
      ...ME,
      'GET /sales?status=open&q=&page=1': { status: 200, body: list([]) },
      'GET /sales?status=cancelled&q=&page=1': { status: 200, body: list([]) },
      'GET /stock?status=open&q=&page=1': {
        status: 200,
        body: { items: [], total: 0, page: 1, pageSize: 20 },
      },
    });
    const router = renderApp('/app/estoque');
    fireEvent.click(await screen.findByRole('link', { name: 'Vendas' }));
    expect(await screen.findByText('Nenhuma venda aqui ainda.')).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: 'Canceladas' }));
    await waitFor(() => expect(router.state.location.search).toBe('?status=cancelled'));
  });
});

describe('new sale', () => {
  it('starts from the stock, suggests the asking price and saves a draft', async () => {
    const calls = mockApi({
      ...ME,
      [`GET /stock/${ENTRY_ID}`]: { status: 200, body: stockEntry() },
      'GET /parties?q=comp&page=1': { status: 200, body: people(BUYER_ID, 'Comprador Fictício') },
      'POST /sales': { status: 201, body: sale() },
    });
    const router = renderApp(`/app/estoque/${ENTRY_ID}`);
    fireEvent.click(await screen.findByRole('link', { name: 'Vender' }));
    await screen.findByRole('heading', { name: 'Nova venda' });

    expect((screen.getByLabelText('Preço de venda (R$)') as HTMLInputElement).value).toBe(
      '52.900,00',
    );
    await pickBuyer();
    fill('Forma de pagamento 1', 'pix');
    fill('Valor 1 (R$)', '10.000');
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar forma de pagamento' }));
    fill('Forma de pagamento 2', 'financing');
    fill('Valor 2 (R$)', '42.900,00');
    expect(screen.getByText(/Soma dos pagamentos: R\$ 52\.900,00 de R\$ 52\.900,00/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar rascunho' }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/app/vendas/${SALE_ID}`));
    expect(postBody(calls, 'POST /sales')).toMatchObject({
      stockEntryId: ENTRY_ID,
      buyerPartyId: BUYER_ID,
      price: 5_290_000,
      payments: [
        { method: 'pix', amount: 1_000_000, tradeIn: null },
        { method: 'financing', amount: 4_290_000, tradeIn: null },
      ],
    });
  });

  it('warns about price below cost, reservation for someone else and missing amount', async () => {
    mockApi({
      ...ME,
      [`GET /stock/${ENTRY_ID}`]: {
        status: 200,
        body: stockEntry({
          status: 'reserved',
          reservedParty: { id: OTHER_ID, name: 'Outra Pessoa' },
        }),
      },
      'GET /parties?q=comp&page=1': { status: 200, body: people(BUYER_ID, 'Comprador Fictício') },
    });
    renderApp(`/app/vendas/nova?entrada=${ENTRY_ID}`);
    // O formulário aparece depois de carregar o veículo do estoque.
    await screen.findByLabelText('Preço de venda (R$)');
    await pickBuyer();
    expect(screen.getByText(/reservado para Outra Pessoa/)).toBeTruthy();

    fill('Preço de venda (R$)', '40.000');
    expect(screen.getByText('Preço abaixo do custo total do veículo (R$ 45.850,50).')).toBeTruthy();
    fill('Valor 1 (R$)', '30.000');
    expect(screen.getByText(/\(faltam R\$ 10\.000,00\)/)).toBeTruthy();
  });

  it('sends a trade-in registered on the spot', async () => {
    const calls = mockApi({
      ...ME,
      [`GET /stock/${ENTRY_ID}`]: { status: 200, body: stockEntry() },
      'GET /parties?q=comp&page=1': { status: 200, body: people(BUYER_ID, 'Comprador Fictício') },
      'POST /sales': { status: 201, body: sale() },
      [`GET /sales/${SALE_ID}`]: { status: 200, body: sale() },
    });
    renderApp(`/app/vendas/nova?entrada=${ENTRY_ID}`);
    // O formulário aparece depois de carregar o veículo do estoque.
    await screen.findByLabelText('Preço de venda (R$)');
    await pickBuyer();
    fill('Forma de pagamento 1', 'trade_in');
    fill('Valor da troca 1 (R$)', '52.900');
    const payment = screen.getByRole('group', { name: 'Pagamento 1' });
    fill(/^Chassi/, '9bwzzz377vt004252');
    fill(/^Marca/, 'Fiat');
    fill(/^Modelo/, 'Uno');
    fill(/^Ano de fabricação/, '2012');
    fill(/^Ano do modelo/, '2013');
    fill('Quilometragem da troca 1', '98000');
    expect(within(payment).getByText('Veículo recebido na troca')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar rascunho' }));

    await waitFor(() => expect(calls.some((c) => c.key === 'POST /sales')).toBe(true));
    expect(postBody(calls, 'POST /sales').payments).toEqual([
      {
        method: 'trade_in',
        amount: 5_290_000,
        notes: null,
        tradeIn: {
          vehicleId: null,
          km: 98000,
          vehicle: expect.objectContaining({ chassis: '9BWZZZ377VT004252', model: 'Uno' }),
        },
      },
    ]);
  });

  it('sends a trade-in with an already registered vehicle', async () => {
    const vehicles: VehicleListResponse = {
      items: [
        {
          ...stockEntry().vehicle,
          id: TRADE_VEHICLE_ID,
          brand: 'Fiat',
          model: 'Uno',
          version: null,
          plate: 'TRC1B23',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    };
    const calls = mockApi({
      ...ME,
      [`GET /stock/${ENTRY_ID}`]: { status: 200, body: stockEntry() },
      'GET /parties?q=comp&page=1': { status: 200, body: people(BUYER_ID, 'Comprador Fictício') },
      'GET /vehicles?q=uno&page=1': { status: 200, body: vehicles },
      'POST /sales': { status: 201, body: sale() },
      [`GET /sales/${SALE_ID}`]: { status: 200, body: sale() },
    });
    renderApp(`/app/vendas/nova?entrada=${ENTRY_ID}`);
    // O formulário aparece depois de carregar o veículo do estoque.
    await screen.findByLabelText('Preço de venda (R$)');
    await pickBuyer();
    fill('Forma de pagamento 1', 'trade_in');
    fill('Valor da troca 1 (R$)', '52.900');
    fireEvent.click(screen.getByLabelText('Já cadastrado'));
    fireEvent.change(screen.getByLabelText('Veículo da troca 1'), { target: { value: 'uno' } });
    fireEvent.click(await screen.findByRole('button', { name: /Fiat Uno/ }));
    fill('Quilometragem da troca 1', '98000');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar rascunho' }));

    await waitFor(() => expect(calls.some((c) => c.key === 'POST /sales')).toBe(true));
    expect(postBody(calls, 'POST /sales').payments).toEqual([
      {
        method: 'trade_in',
        amount: 5_290_000,
        notes: null,
        tradeIn: { vehicleId: TRADE_VEHICLE_ID, vehicle: null, km: 98000 },
      },
    ]);
  });

  it('validates before calling the API', async () => {
    const calls = mockApi({
      ...ME,
      [`GET /stock/${ENTRY_ID}`]: { status: 200, body: stockEntry() },
    });
    renderApp(`/app/vendas/nova?entrada=${ENTRY_ID}`);
    // O formulário aparece depois de carregar o veículo do estoque.
    await screen.findByLabelText('Preço de venda (R$)');
    fill('Preço de venda (R$)', '');
    fill('Forma de pagamento 1', 'trade_in');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar rascunho' }));
    expect(await screen.findByText('Escolha o comprador')).toBeTruthy();
    expect(screen.getByText('Informe o preço de venda')).toBeTruthy();
    expect(screen.getByText('Informe o chassi')).toBeTruthy();
    expect(calls.some((c) => c.key === 'POST /sales')).toBe(false);
  });
});

describe('sale page', () => {
  it('shows a draft with margin and confirms it', async () => {
    mockApi({
      ...ME,
      [`GET /sales/${SALE_ID}`]: { status: 200, body: sale() },
      [`POST /sales/${SALE_ID}/confirm`]: {
        status: 200,
        body: sale({ status: 'confirmed', confirmedAt: '2026-11-29T15:00:00.000Z' }),
      },
      [`GET /sales/${SALE_ID}/issuance`]: { status: 200, body: { issuance: null } },
    });
    renderApp(`/app/vendas/${SALE_ID}`);
    expect(await screen.findByText('R$ 7.049,50')).toBeTruthy(); // 52.900,00 − 45.850,50
    expect(screen.getByText('Banco fictício')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar venda' }));
    expect(await screen.findByText('Confirmada')).toBeTruthy();
    expect(screen.getByLabelText('Chave da nota emitida (fora do NotaMotors)')).toBeTruthy();
  });

  it('shows why the confirmation failed', async () => {
    const message = 'Complete o CPF/CNPJ do comprador antes de confirmar a venda';
    mockApi({
      ...ME,
      [`GET /sales/${SALE_ID}`]: { status: 200, body: sale() },
      [`POST /sales/${SALE_ID}/confirm`]: {
        status: 422,
        body: { message, fields: { buyerPartyId: [message] } },
      },
    });
    renderApp(`/app/vendas/${SALE_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar venda' }));
    expect(await screen.findByText(message)).toBeTruthy();
  });

  it('edits the draft keeping a trade-in by vehicle id and without the stock entry id', async () => {
    const withTradeIn = sale({
      payments: [
        {
          id: 'p1',
          method: 'trade_in',
          amount: 5_290_000,
          tradeIn: {
            vehicle: {
              ...vehicle,
              id: TRADE_VEHICLE_ID,
              brand: 'Fiat',
              model: 'Uno',
              version: null,
              plate: 'TRC1B23',
            },
            km: 98000,
            stockEntryId: null,
          },
          notes: null,
        },
      ],
    });
    const calls = mockApi({
      ...ME,
      [`GET /sales/${SALE_ID}`]: { status: 200, body: withTradeIn },
      [`PUT /sales/${SALE_ID}`]: { status: 200, body: withTradeIn },
    });
    renderApp(`/app/vendas/${SALE_ID}`);
    expect(await screen.findByText(/entra no estoque ao confirmar/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Editar rascunho' }));
    expect(screen.getByText('Fiat Uno · TRC1B23')).toBeTruthy();
    fill('Quilometragem da troca 1', '99000');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar rascunho' }));

    await waitFor(() => expect(calls.some((c) => c.key === `PUT /sales/${SALE_ID}`)).toBe(true));
    const body = postBody(calls, `PUT /sales/${SALE_ID}`);
    expect(body).not.toHaveProperty('stockEntryId');
    expect(body.payments).toEqual([
      {
        method: 'trade_in',
        amount: 5_290_000,
        notes: null,
        tradeIn: { vehicleId: TRADE_VEHICLE_ID, vehicle: null, km: 99000 },
      },
    ]);
  });

  it('discarding a draft asks for a reason', async () => {
    const calls = mockApi({
      ...ME,
      [`GET /sales/${SALE_ID}`]: { status: 200, body: sale() },
      [`POST /sales/${SALE_ID}/cancel`]: {
        status: 200,
        body: sale({
          status: 'cancelled',
          cancelledAt: '2026-11-29T15:00:00.000Z',
          cancelReason: 'Cliente desistiu',
        }),
      },
    });
    renderApp(`/app/vendas/${SALE_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar rascunho' }));
    expect(await screen.findByText('Informe o motivo do cancelamento')).toBeTruthy();
    fill('Motivo', 'Cliente desistiu');
    fireEvent.click(screen.getByRole('button', { name: 'Descartar rascunho' }));
    expect(await screen.findByText('Motivo do cancelamento: Cliente desistiu')).toBeTruthy();
    expect(postBody(calls, `POST /sales/${SALE_ID}/cancel`)).toEqual({
      reason: 'Cliente desistiu',
    });
  });

  it('a confirmed sale: saves the invoice key; only the owner sees "cancel"', async () => {
    const confirmed = sale({ status: 'confirmed', confirmedAt: '2026-11-29T15:00:00.000Z' });
    const key = '52060433009911002506550120000007800267301615';
    const calls = mockApi({
      ...ME,
      [`GET /sales/${SALE_ID}`]: { status: 200, body: confirmed },
      [`GET /sales/${SALE_ID}/issuance`]: { status: 200, body: { issuance: null } },
      [`PUT /sales/${SALE_ID}/invoice`]: {
        status: 200,
        body: { ...confirmed, externalInvoiceKey: key },
      },
    });
    renderApp(`/app/vendas/${SALE_ID}`);
    expect(await screen.findByRole('heading', { name: 'Cancelar venda' })).toBeTruthy();
    fill('Chave da nota emitida (fora do NotaMotors)', key);
    fireEvent.click(screen.getByRole('button', { name: 'Salvar chave' }));
    expect(await screen.findByText(/Chave informada: 5206 0433/)).toBeTruthy();
    expect(postBody(calls, `PUT /sales/${SALE_ID}/invoice`)).toEqual({ externalInvoiceKey: key });
  });

  it('a seller does not see the cancel option of a confirmed sale', async () => {
    mockApi({
      'GET /auth/me': { status: 200, body: { ...fakeMe(), role: 'seller' } },
      [`GET /sales/${SALE_ID}`]: {
        status: 200,
        body: sale({ status: 'confirmed', confirmedAt: '2026-11-29T15:00:00.000Z' }),
      },
      [`GET /sales/${SALE_ID}/issuance`]: { status: 200, body: { issuance: null } },
    });
    renderApp(`/app/vendas/${SALE_ID}`);
    expect(await screen.findByRole('heading', { name: 'Nota fiscal' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Cancelar venda' })).toBeNull();
  });

  it('shows "not found" for a sale of another store', async () => {
    mockApi({
      ...ME,
      'GET /sales/outro-id': { status: 404, body: { message: 'Venda não encontrada' } },
    });
    renderApp('/app/vendas/outro-id');
    expect(await screen.findByRole('heading', { name: 'Venda não encontrada' })).toBeTruthy();
  });
});

describe('invoice issued by NotaMotors', () => {
  const confirmed = () => sale({ status: 'confirmed', confirmedAt: '2026-11-29T15:00:00.000Z' });
  const issuance = (overrides: Record<string, unknown> = {}) => ({
    id: 'i1',
    saleId: SALE_ID,
    reference: 'nm-i1',
    status: 'processing',
    accessKey: null,
    number: null,
    series: null,
    sefazCode: null,
    sefazMessage: null,
    requestedAt: '2026-12-09T15:00:00.000Z',
    authorizedAt: null,
    cancelledAt: null,
    cancelReason: null,
    cancelSefazCode: null,
    cancelSefazMessage: null,
    ...overrides,
  });
  const KEY = '24261212345678000195550010000000011000000014';

  it('owner issues the invoice, then refreshes it while SEFAZ is processing', async () => {
    let posts = 0;
    const calls = mockApi({
      ...ME,
      [`GET /sales/${SALE_ID}`]: { status: 200, body: confirmed() },
      [`GET /sales/${SALE_ID}/issuance`]: { status: 200, body: { issuance: null } },
      [`POST /sales/${SALE_ID}/issuance`]: () => {
        posts += 1;
        return {
          status: 200,
          body: {
            issuance:
              posts === 1
                ? issuance()
                : issuance({ status: 'authorized', accessKey: KEY, number: '1', series: '1' }),
          },
        };
      },
    });
    renderApp(`/app/vendas/${SALE_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Emitir nota' }));

    expect(await screen.findByText('Em processamento na SEFAZ')).toBeTruthy();
    // Em processamento: sem campo de chave externa (a nota está sendo emitida aqui).
    expect(screen.queryByLabelText('Chave da nota emitida (fora do NotaMotors)')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Atualizar situação' }));
    expect(await screen.findByText('Autorizada')).toBeTruthy();
    expect(screen.getByText(/2426 1212/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Emitir nota|Atualizar situação/ })).toBeNull();
    expect(calls.filter((c) => c.key === `POST /sales/${SALE_ID}/issuance`)).toHaveLength(2);
  });

  it('an authorized invoice hides the cancel option', async () => {
    mockApi({
      ...ME,
      [`GET /sales/${SALE_ID}`]: { status: 200, body: confirmed() },
      [`GET /sales/${SALE_ID}/issuance`]: {
        status: 200,
        body: {
          issuance: issuance({ status: 'authorized', accessKey: KEY, number: '7', series: '1' }),
        },
      },
    });
    renderApp(`/app/vendas/${SALE_ID}`);
    expect(await screen.findByText('Autorizada')).toBeTruthy();
    expect(screen.getByText(/o cancelamento da nota ainda/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancelar venda' })).toBeNull();
  });

  it('shows why the issuance was refused, and the SEFAZ rejection', async () => {
    mockApi({
      ...ME,
      [`GET /sales/${SALE_ID}`]: { status: 200, body: confirmed() },
      [`GET /sales/${SALE_ID}/issuance`]: {
        status: 200,
        body: {
          issuance: issuance({
            status: 'rejected',
            sefazCode: '539',
            sefazMessage: 'Rejeição fictícia',
          }),
        },
      },
      [`POST /sales/${SALE_ID}/issuance`]: {
        status: 422,
        body: { message: 'Regras fiscais aguardando validação do contador' },
      },
    });
    renderApp(`/app/vendas/${SALE_ID}`);
    expect(await screen.findByText('539 · Rejeição fictícia')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar emitir de novo' }));
    expect(await screen.findByText('Regras fiscais aguardando validação do contador')).toBeTruthy();
  });

  it('owner cancels an authorized invoice with a justification', async () => {
    const authorized = issuance({
      status: 'authorized',
      accessKey: KEY,
      number: '7',
      series: '1',
      authorizedAt: '2026-12-09T15:01:00.000Z',
    });
    const reason = 'Venda desfeita a pedido do comprador';
    const calls = mockApi({
      ...ME,
      [`GET /sales/${SALE_ID}`]: { status: 200, body: confirmed() },
      [`GET /sales/${SALE_ID}/issuance`]: { status: 200, body: { issuance: authorized } },
      [`POST /sales/${SALE_ID}/issuance/cancel`]: {
        status: 200,
        body: {
          issuance: {
            ...authorized,
            status: 'cancelled',
            cancelledAt: '2026-12-09T16:00:00.000Z',
            cancelReason: reason,
          },
        },
      },
    });
    renderApp(`/app/vendas/${SALE_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar nota' }));

    fill('Justificativa do cancelamento', 'curta');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento da nota' }));
    expect(
      await screen.findByText('A justificativa precisa ter pelo menos 15 caracteres'),
    ).toBeTruthy();
    expect(calls.some((c) => c.key === `POST /sales/${SALE_ID}/issuance/cancel`)).toBe(false);

    fill('Justificativa do cancelamento', reason);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento da nota' }));
    expect(await screen.findByText('Cancelada')).toBeTruthy();
    expect(screen.getByText(reason)).toBeTruthy();
    expect(postBody(calls, `POST /sales/${SALE_ID}/issuance/cancel`)).toEqual({ reason });
    // Nota cancelada: a venda pode ser cancelada de novo.
    expect(screen.getByRole('button', { name: 'Cancelar venda' })).toBeTruthy();
  });

  it('shows the SEFAZ refusal of a cancellation; the invoice stays authorized', async () => {
    mockApi({
      ...ME,
      [`GET /sales/${SALE_ID}`]: { status: 200, body: confirmed() },
      [`GET /sales/${SALE_ID}/issuance`]: {
        status: 200,
        body: {
          issuance: issuance({
            status: 'authorized',
            accessKey: KEY,
            cancelSefazCode: '501',
            cancelSefazMessage: 'Prazo fictício',
          }),
        },
      },
    });
    renderApp(`/app/vendas/${SALE_ID}`);
    expect(await screen.findByText('Cancelamento recusado: 501 · Prazo fictício')).toBeTruthy();
    expect(screen.getByText('Autorizada')).toBeTruthy();
  });

  describe('correction letters', () => {
    const TEXT = 'Correção do complemento do endereço do destinatário';
    const authorizedNote = () =>
      issuance({ status: 'authorized', accessKey: KEY, number: '7', series: '1' });
    const letter = (overrides: Record<string, unknown> = {}) => ({
      id: 'c1',
      text: TEXT,
      status: 'authorized',
      sequence: 1,
      sefazCode: '135',
      sefazMessage: 'Evento registrado e vinculado a NF-e',
      createdAt: '2026-12-10T12:00:00.000Z',
      ...overrides,
    });

    it('owner sends a letter; the newest authorized one is marked as valid', async () => {
      const calls = mockApi({
        ...ME,
        [`GET /sales/${SALE_ID}`]: { status: 200, body: confirmed() },
        [`GET /sales/${SALE_ID}/issuance`]: { status: 200, body: { issuance: authorizedNote() } },
        [`GET /sales/${SALE_ID}/issuance/corrections`]: {
          status: 200,
          body: { corrections: [letter()] },
        },
        [`POST /sales/${SALE_ID}/issuance/corrections`]: {
          status: 201,
          body: { correction: letter({ id: 'c2', sequence: 2, text: `${TEXT} (segunda)` }) },
        },
      });
      renderApp(`/app/vendas/${SALE_ID}`);
      expect(await screen.findByText(/Carta nº 1 .* vale esta/)).toBeTruthy();

      fill('Correção', 'curta');
      fireEvent.click(screen.getByRole('button', { name: 'Enviar carta de correção' }));
      expect(
        await screen.findByText('A correção precisa ter pelo menos 15 caracteres'),
      ).toBeTruthy();
      expect(calls.some((c) => c.key === `POST /sales/${SALE_ID}/issuance/corrections`)).toBe(
        false,
      );

      fill('Correção', `${TEXT} (segunda)`);
      fireEvent.click(screen.getByRole('button', { name: 'Enviar carta de correção' }));
      expect(await screen.findByText(/Carta nº 2 .* vale esta/)).toBeTruthy();
      expect(screen.queryByText(/Carta nº 1 .* vale esta/)).toBeNull();
      expect(postBody(calls, `POST /sales/${SALE_ID}/issuance/corrections`)).toEqual({
        text: `${TEXT} (segunda)`,
      });
    });

    it('shows a letter refused by SEFAZ with its message', async () => {
      mockApi({
        ...ME,
        [`GET /sales/${SALE_ID}`]: { status: 200, body: confirmed() },
        [`GET /sales/${SALE_ID}/issuance`]: { status: 200, body: { issuance: authorizedNote() } },
        [`GET /sales/${SALE_ID}/issuance/corrections`]: {
          status: 200,
          body: {
            corrections: [
              letter({
                status: 'rejected',
                sequence: null,
                sefazCode: '573',
                sefazMessage: 'Recusa fictícia',
              }),
            ],
          },
        },
      });
      renderApp(`/app/vendas/${SALE_ID}`);
      expect(await screen.findByText(/Recusada pela SEFAZ/)).toBeTruthy();
      expect(screen.getByText('573 · Recusa fictícia')).toBeTruthy();
    });

    it('a cancelled note shows its letters without the form; a seller never sees the form', async () => {
      mockApi({
        ...ME,
        [`GET /sales/${SALE_ID}`]: { status: 200, body: confirmed() },
        [`GET /sales/${SALE_ID}/issuance`]: {
          status: 200,
          body: {
            issuance: issuance({
              status: 'cancelled',
              accessKey: KEY,
              cancelledAt: '2026-12-10T13:00:00.000Z',
              cancelReason: 'Venda desfeita a pedido do comprador',
            }),
          },
        },
        [`GET /sales/${SALE_ID}/issuance/corrections`]: {
          status: 200,
          body: { corrections: [letter()] },
        },
      });
      renderApp(`/app/vendas/${SALE_ID}`);
      expect(await screen.findByText(TEXT)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Enviar carta de correção' })).toBeNull();
      cleanup();
      vi.unstubAllGlobals();

      mockApi({
        'GET /auth/me': { status: 200, body: { ...fakeMe(), role: 'seller' } },
        [`GET /sales/${SALE_ID}`]: { status: 200, body: confirmed() },
        [`GET /sales/${SALE_ID}/issuance`]: { status: 200, body: { issuance: authorizedNote() } },
        [`GET /sales/${SALE_ID}/issuance/corrections`]: {
          status: 200,
          body: { corrections: [] },
        },
      });
      renderApp(`/app/vendas/${SALE_ID}`);
      expect(await screen.findByText('Nenhuma carta de correção enviada.')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Enviar carta de correção' })).toBeNull();
    });
  });

  it('a seller sees the invoice status but cannot issue', async () => {
    mockApi({
      'GET /auth/me': { status: 200, body: { ...fakeMe(), role: 'seller' } },
      [`GET /sales/${SALE_ID}`]: { status: 200, body: confirmed() },
      [`GET /sales/${SALE_ID}/issuance`]: { status: 200, body: { issuance: issuance() } },
    });
    renderApp(`/app/vendas/${SALE_ID}`);
    expect(await screen.findByText('Em processamento na SEFAZ')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Atualizar situação' })).toBeNull();
  });

  it('with an external invoice key, there is no "Emitir nota" button', async () => {
    mockApi({
      ...ME,
      [`GET /sales/${SALE_ID}`]: {
        status: 200,
        body: {
          ...confirmed(),
          externalInvoiceKey: '52060433009911002506550120000007800267301615',
        },
      },
      [`GET /sales/${SALE_ID}/issuance`]: { status: 200, body: { issuance: null } },
    });
    renderApp(`/app/vendas/${SALE_ID}`);
    expect(await screen.findByText(/Chave informada/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Emitir nota' })).toBeNull();
  });
});

describe('salesperson and seller view', () => {
  it('the sale can be registered for another person of the team', async () => {
    const calls = mockApi({
      ...ME,
      [`GET /stock/${ENTRY_ID}`]: { status: 200, body: stockEntry() },
      'GET /parties?q=comp&page=1': { status: 200, body: people(BUYER_ID, 'Comprador Fictício') },
      'POST /sales': { status: 201, body: sale() },
      [`GET /sales/${SALE_ID}`]: { status: 200, body: sale() },
    });
    renderApp(`/app/vendas/nova?entrada=${ENTRY_ID}`);
    await screen.findByLabelText('Preço de venda (R$)');
    const select = screen.getByLabelText('Vendido por') as HTMLSelectElement;
    await waitFor(() => expect(select.options).toHaveLength(2));
    expect(select.options[0]!.text).toBe('Maria Teste (você)');
    fill('Vendido por', '01a21cdf-0000-7000-8000-000000000061');
    await pickBuyer();
    fill('Forma de pagamento 1', 'pix');
    fill('Valor 1 (R$)', '52.900');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar rascunho' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /sales')).toBe(true));
    expect(postBody(calls, 'POST /sales').salespersonUserId).toBe(
      '01a21cdf-0000-7000-8000-000000000061',
    );
  });

  it('a seller sees the price but not the cost nor the margin', async () => {
    mockApi({
      'GET /auth/me': { status: 200, body: { ...fakeMe(), role: 'seller' } },
      ...TEAM,
      [`GET /sales/${SALE_ID}`]: {
        status: 200,
        body: sale({ stockEntry: { ...sale().stockEntry, totalCost: null } }),
      },
    });
    renderApp(`/app/vendas/${SALE_ID}`);
    expect(await screen.findByText('Preço')).toBeTruthy();
    expect(screen.queryByText('Custo total do veículo')).toBeNull();
    expect(screen.queryByText('Margem')).toBeNull();
  });
});
