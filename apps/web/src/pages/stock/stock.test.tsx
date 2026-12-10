import type {
  PartyListResponse,
  RenaveDocumentsResponse,
  StockEntryDetailResponse,
  StockListResponse,
  VehicleListResponse,
} from '@notamotors/shared';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeMe, mockApi, renderApp } from '../../test/render-app';

afterEach(() => {
  vi.unstubAllGlobals();
});

const ME = { 'GET /auth/me': { status: 200, body: fakeMe() } };
const ENTRY_ID = '01a21cdf-0000-7000-8000-000000000021';
const SELLER_ID = '01a21cdf-0000-7000-8000-000000000001';
const BUYER_ID = '01a21cdf-0000-7000-8000-000000000002';
const VEHICLE_ID = '01a21cdf-0000-7000-8000-000000000011';

const NO_DOCUMENTS: RenaveDocumentsResponse = {
  crvNumber: null,
  crvSecurityCode: null,
  hasCrvSecurityCode: false,
  sellerSignatureKind: null,
  sellerSignedAt: null,
  entryCheckKind: null,
  entryCheckReference: null,
  entryCheckOn: null,
};

// Dados fictícios.
function entry(overrides: Partial<StockEntryDetailResponse> = {}): StockEntryDetailResponse {
  return {
    id: ENTRY_ID,
    status: 'available',
    entryDate: '2026-11-21',
    entryKm: 52000,
    askingPrice: 5_290_000,
    reservedParty: null,
    reservedUntil: null,
    vehicle: {
      id: VEHICLE_ID,
      category: 'car',
      chassis: '9BWZZZ377VT004251',
      renavam: '00639884962',
      plate: 'ABC1234',
      brand: 'Volkswagen',
      model: 'Gol',
      version: '1.0 MPI',
      manufactureYear: 2019,
      modelYear: 2020,
      color: 'Prata',
      fuel: 'flex',
      notes: null,
      createdAt: '2026-11-21T00:00:00.000Z',
      updatedAt: '2026-11-21T00:00:00.000Z',
    },
    acquisition: {
      id: '01a21cdf-0000-7000-8000-000000000031',
      kind: 'purchase',
      seller: { id: SELLER_ID, name: 'Vendedor Fictício' },
      sellerFiscalType: 'person',
      acquiredOn: '2026-11-20',
      amount: 4_500_050,
      invoiceKey: '52060433009911002506550120000007800267301615',
      invoiceNumber: '780',
      invoiceSeries: '1',
      invoiceIssuer: 'store',
      presumedCreditAmount: null,
      presumedCreditValidated: false,
      notes: null,
      documents: NO_DOCUMENTS,
    },
    events: [
      {
        id: 'e1',
        fromStatus: null,
        toStatus: 'available',
        occurredAt: '2026-11-21T17:05:00.000Z',
        note: 'Entrada por compra',
      },
    ],
    costs: [],
    preparationTotal: 0,
    totalCost: 4_500_050,
    createdAt: '2026-11-21T00:00:00.000Z',
    updatedAt: '2026-11-21T00:00:00.000Z',
    ...overrides,
  };
}

const list = (items: StockEntryDetailResponse[], total = items.length): StockListResponse => ({
  items,
  total,
  page: 1,
  pageSize: 20,
});

const people: PartyListResponse = {
  items: [
    {
      id: SELLER_ID,
      kind: 'person',
      document: '52998224725',
      name: 'Vendedor Fictício',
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
};

function fill(label: string, value: string) {
  const el = screen.getByLabelText(label);
  fireEvent.input(el, { target: { value } });
  fireEvent.change(el, { target: { value } });
}

async function pickSeller(label = 'Quem vendeu', name = 'Vendedor Fictício') {
  fireEvent.change(screen.getByLabelText(label), { target: { value: 'vend' } });
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(name) }));
}

describe('stock list', () => {
  it('shows vehicles in stock with status, plate, entry date, reservation and price', async () => {
    mockApi({
      ...ME,
      'GET /stock?status=open&q=&page=1': {
        status: 200,
        body: list([
          entry(),
          entry({
            id: 'x2',
            status: 'reserved',
            askingPrice: null,
            reservedParty: { id: BUYER_ID, name: 'Comprador Fictício' },
          }),
        ]),
      },
    });
    renderApp('/app/estoque');
    expect(await screen.findAllByText('Volkswagen Gol 1.0 MPI')).toHaveLength(2);
    expect(screen.getByText('2019/2020 · ABC-1234 · Entrada em 21/11/2026')).toBeTruthy();
    expect(screen.getByText('R$ 52.900,00')).toBeTruthy();
    expect(
      screen.getByText(
        '2019/2020 · ABC-1234 · Entrada em 21/11/2026 · Reservado para Comprador Fictício',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Disponível')).toBeTruthy();
    expect(screen.getByText('Reservado')).toBeTruthy();
  });

  it('filters by status through the URL and shows an empty state', async () => {
    mockApi({
      ...ME,
      'GET /stock?status=open&q=&page=1': { status: 200, body: list([]) },
      'GET /stock?status=sold&q=&page=1': { status: 200, body: list([]) },
    });
    const router = renderApp('/app/estoque');
    expect(
      await screen.findByText('Nenhum veículo em estoque. Dê entrada no primeiro pela compra.'),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('link', { name: 'Vendidos' }));
    expect(await screen.findByText('Nenhum veículo vendido ainda.')).toBeTruthy();
    expect(router.state.location.search).toBe('?status=sold');
    expect(screen.getByRole('link', { name: 'Vendidos' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it('is linked from the main menu', async () => {
    mockApi({ ...ME, 'GET /stock?status=open&q=&page=1': { status: 200, body: list([]) } });
    const router = renderApp('/app/veiculos/novo');
    fireEvent.click(await screen.findByRole('link', { name: 'Estoque' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/app/estoque'));
  });
});

describe('purchase entry', () => {
  it('registers a purchase with a new vehicle and opens its page', async () => {
    const calls = mockApi({
      ...ME,
      'GET /parties?q=vend&page=1': { status: 200, body: people },
      'POST /stock/purchases': { status: 201, body: entry() },
      [`GET /stock/${ENTRY_ID}`]: { status: 200, body: entry() },
    });
    const router = renderApp('/app/estoque/entrada');
    await screen.findByRole('heading', { name: 'Entrada por compra' });

    await pickSeller();
    fill('Chassi', '9bwzzz377vt004251');
    fill('Marca', 'Volkswagen');
    fill('Modelo', 'Gol');
    fill('Ano de fabricação', '2019');
    fill('Ano do modelo', '2020');
    fill('Data da compra', '2026-11-20');
    fill('Data de entrada no estoque', '2026-11-21');
    fill('Valor da compra (R$)', '45.000,50');
    fill('Preço anunciado (R$)', '52.900');
    fill('Quilometragem na entrada', '52000');
    fill('Número do CRV', '123.456');
    fireEvent.click(screen.getByRole('button', { name: 'Dar entrada' }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/app/estoque/${ENTRY_ID}`));
    const body = calls.find((c) => c.key === 'POST /stock/purchases')?.body as Record<
      string,
      unknown
    >;
    expect(body).toMatchObject({
      sellerPartyId: SELLER_ID,
      vehicleId: null,
      vehicle: { chassis: '9BWZZZ377VT004251', manufactureYear: 2019 },
      amount: 4_500_050,
      askingPrice: 5_290_000,
      entryKm: 52000,
      acquiredOn: '2026-11-20',
      entryDate: '2026-11-21',
      documents: { crvNumber: '123456', sellerSignatureKind: null },
    });
  });

  it('uses an already registered vehicle', async () => {
    const vehicles: VehicleListResponse = {
      items: [entry().vehicle],
      total: 1,
      page: 1,
      pageSize: 20,
    };
    const calls = mockApi({
      ...ME,
      'GET /parties?q=vend&page=1': { status: 200, body: people },
      'GET /vehicles?q=abc&page=1': { status: 200, body: vehicles },
      'POST /stock/purchases': { status: 201, body: entry() },
      [`GET /stock/${ENTRY_ID}`]: { status: 200, body: entry() },
    });
    renderApp('/app/estoque/entrada');
    await screen.findByRole('heading', { name: 'Entrada por compra' });

    await pickSeller();
    fireEvent.click(screen.getByLabelText('Já cadastrado'));
    fireEvent.change(screen.getByLabelText('Veículo'), { target: { value: 'abc' } });
    fireEvent.click(await screen.findByRole('button', { name: /Volkswagen Gol/ }));
    fill('Valor da compra (R$)', '45000');
    fill('Quilometragem na entrada', '52000');
    fireEvent.click(screen.getByRole('button', { name: 'Dar entrada' }));

    await waitFor(() => expect(calls.some((c) => c.key === 'POST /stock/purchases')).toBe(true));
    const body = calls.find((c) => c.key === 'POST /stock/purchases')?.body as Record<
      string,
      unknown
    >;
    expect(body).toMatchObject({ vehicleId: VEHICLE_ID, vehicle: null, amount: 4_500_000 });
  });

  it('validates before calling the API: seller, vehicle and amount', async () => {
    const calls = mockApi(ME);
    renderApp('/app/estoque/entrada');
    await screen.findByRole('heading', { name: 'Entrada por compra' });
    fireEvent.click(screen.getByRole('button', { name: 'Dar entrada' }));

    expect(await screen.findByText('Escolha o vendedor')).toBeTruthy();
    expect(screen.getByText('Informe o chassi')).toBeTruthy();
    expect(screen.getByText('Informe o valor da compra')).toBeTruthy();
    expect(calls.some((c) => c.key === 'POST /stock/purchases')).toBe(false);
  });

  it('shows the 422 from the server on the seller field', async () => {
    const message = 'Complete o CPF/CNPJ do vendedor antes de registrar a compra';
    mockApi({
      ...ME,
      'GET /parties?q=vend&page=1': { status: 200, body: people },
      'POST /stock/purchases': {
        status: 422,
        body: { message, fields: { sellerPartyId: [message] } },
      },
    });
    renderApp('/app/estoque/entrada');
    await screen.findByRole('heading', { name: 'Entrada por compra' });
    await pickSeller();
    fill('Chassi', '9BWZZZ377VT004251');
    fill('Marca', 'Volkswagen');
    fill('Modelo', 'Gol');
    fill('Ano de fabricação', '2019');
    fill('Ano do modelo', '2019');
    fill('Valor da compra (R$)', '45000');
    fill('Quilometragem na entrada', '0');
    fireEvent.click(screen.getByRole('button', { name: 'Dar entrada' }));

    expect(await screen.findByText(message)).toBeTruthy();
  });
});

describe('stock entry page', () => {
  it('shows vehicle, purchase and history', async () => {
    mockApi({ ...ME, [`GET /stock/${ENTRY_ID}`]: { status: 200, body: entry() } });
    renderApp(`/app/estoque/${ENTRY_ID}`);
    expect(await screen.findByRole('heading', { name: 'Volkswagen Gol 1.0 MPI' })).toBeTruthy();
    // Valor da compra aparece na compra e nos totais; sem custos, o total é o próprio valor.
    expect(screen.getAllByText('R$ 45.000,50')).toHaveLength(3);
    expect(screen.getByText('R$ 52.900,00')).toBeTruthy();
    expect(screen.getByText('52.000 km')).toBeTruthy();
    expect(screen.getByText('Pessoa física')).toBeTruthy();
    expect(screen.getByText('5206 0433 0099 1100 2506 5501 2000 0007 8002 6730 1615')).toBeTruthy();
    expect(screen.getByText('Não calculado: aguarda regra validada por contador')).toBeTruthy();
    expect(screen.getByText('Entrou como disponível')).toBeTruthy();
    expect(screen.getByText('21/11/2026 14:05 · Entrada por compra')).toBeTruthy();
  });

  it('reserves for a person and then releases', async () => {
    const reserved = entry({
      status: 'reserved',
      reservedParty: { id: SELLER_ID, name: 'Vendedor Fictício' },
      reservedUntil: '2026-12-10',
    });
    const calls = mockApi({
      ...ME,
      [`GET /stock/${ENTRY_ID}`]: { status: 200, body: entry() },
      'GET /parties?q=vend&page=1': { status: 200, body: people },
      [`POST /stock/${ENTRY_ID}/reserve`]: { status: 200, body: reserved },
      [`POST /stock/${ENTRY_ID}/release`]: { status: 200, body: entry() },
      'GET /stock?status=open&q=&page=1': { status: 200, body: list([]) },
    });
    renderApp(`/app/estoque/${ENTRY_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Reservar' }));
    await pickSeller('Reservar para');
    fill('Reservado até', '2026-12-10');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar reserva' }));

    expect(
      await screen.findByText(
        (_, el) =>
          el?.tagName === 'P' &&
          el.textContent === 'Reservado para Vendedor Fictício até 10/12/2026.',
      ),
    ).toBeTruthy();
    expect(calls.find((c) => c.key === `POST /stock/${ENTRY_ID}/reserve`)?.body).toEqual({
      partyId: SELLER_ID,
      until: '2026-12-10',
      note: null,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Liberar reserva' }));
    expect(await screen.findByRole('button', { name: 'Reservar' })).toBeTruthy();
  });

  it('shows the server message when the reservation conflicts', async () => {
    mockApi({
      ...ME,
      [`GET /stock/${ENTRY_ID}`]: { status: 200, body: entry() },
      'GET /parties?q=vend&page=1': { status: 200, body: people },
      [`POST /stock/${ENTRY_ID}/reserve`]: {
        status: 409,
        body: { message: 'Só é possível reservar um veículo disponível' },
      },
    });
    renderApp(`/app/estoque/${ENTRY_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Reservar' }));
    await pickSeller('Reservar para');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar reserva' }));
    expect(await screen.findByText('Só é possível reservar um veículo disponível')).toBeTruthy();
  });

  it('shows "not found" for an entry of another store', async () => {
    mockApi({
      ...ME,
      'GET /stock/outro-id': {
        status: 404,
        body: { message: 'Veículo não encontrado no estoque' },
      },
    });
    renderApp('/app/estoque/outro-id');
    expect(
      await screen.findByRole('heading', { name: 'Veículo não encontrado no estoque' }),
    ).toBeTruthy();
  });
});

describe('preparation costs', () => {
  const COST_ID = '01a21cdf-0000-7000-8000-000000000041';
  const withCost = entry({
    costs: [
      {
        id: COST_ID,
        category: 'bodywork',
        description: 'Pintura do para-choque',
        amount: 85_000,
        incurredOn: '2026-11-25',
        supplier: { id: SELLER_ID, name: 'Vendedor Fictício' },
        notes: null,
        createdAt: '2026-11-25T00:00:00.000Z',
        updatedAt: '2026-11-25T00:00:00.000Z',
      },
    ],
    preparationTotal: 85_000,
    totalCost: 4_585_050,
  });

  it('shows costs, totals and the margin over the asking price', async () => {
    mockApi({ ...ME, [`GET /stock/${ENTRY_ID}`]: { status: 200, body: withCost } });
    renderApp(`/app/estoque/${ENTRY_ID}`);
    expect(await screen.findByText('Pintura do para-choque')).toBeTruthy();
    expect(screen.getByText('Funilaria e pintura · 25/11/2026 · Vendedor Fictício')).toBeTruthy();
    expect(screen.getByText('R$ 45.850,50')).toBeTruthy(); // custo total
    expect(screen.getByText('R$ 7.049,50')).toBeTruthy(); // 52.900,00 − 45.850,50
  });

  it('adds a cost and sends the amount in cents', async () => {
    const calls = mockApi({
      ...ME,
      [`GET /stock/${ENTRY_ID}`]: { status: 200, body: entry() },
      [`POST /stock/${ENTRY_ID}/costs`]: { status: 201, body: withCost },
      'GET /stock?status=open&q=&page=1': { status: 200, body: list([]) },
    });
    renderApp(`/app/estoque/${ENTRY_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Adicionar custo' }));
    fill('Categoria', 'bodywork');
    fill('Descrição', 'Pintura do para-choque');
    fill('Valor (R$)', '850,00');
    fill('Data', '2026-11-25');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar custo' }));

    expect(await screen.findByText('Pintura do para-choque')).toBeTruthy();
    expect(calls.find((c) => c.key === `POST /stock/${ENTRY_ID}/costs`)?.body).toEqual({
      category: 'bodywork',
      description: 'Pintura do para-choque',
      amount: 85_000,
      incurredOn: '2026-11-25',
      supplierPartyId: null,
      notes: null,
    });
    expect(screen.queryByRole('button', { name: 'Salvar custo' })).toBeNull();
  });

  it('validates the cost before calling the API', async () => {
    const calls = mockApi({ ...ME, [`GET /stock/${ENTRY_ID}`]: { status: 200, body: entry() } });
    renderApp(`/app/estoque/${ENTRY_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Adicionar custo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar custo' }));
    expect(await screen.findByText('Escolha a categoria')).toBeTruthy();
    expect(screen.getByText('Descreva o custo')).toBeTruthy();
    expect(screen.getByText('Informe o valor')).toBeTruthy();
    expect(calls.some((c) => c.key.startsWith('POST'))).toBe(false);
  });

  it('edits a cost with the current values filled in', async () => {
    const calls = mockApi({
      ...ME,
      [`GET /stock/${ENTRY_ID}`]: { status: 200, body: withCost },
      [`PUT /stock/${ENTRY_ID}/costs/${COST_ID}`]: { status: 200, body: withCost },
      'GET /stock?status=open&q=&page=1': { status: 200, body: list([]) },
    });
    renderApp(`/app/estoque/${ENTRY_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Pintura do para-choque' }));
    expect((screen.getByLabelText('Valor (R$)') as HTMLInputElement).value).toBe('850,00');
    fill('Valor (R$)', '900');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar custo' }));
    await waitFor(() =>
      expect(
        calls.find((c) => c.key === `PUT /stock/${ENTRY_ID}/costs/${COST_ID}`)?.body,
      ).toMatchObject({ amount: 90_000, supplierPartyId: SELLER_ID }),
    );
  });

  it('deletes a cost only after confirming', async () => {
    const calls = mockApi({
      ...ME,
      [`GET /stock/${ENTRY_ID}`]: { status: 200, body: withCost },
      [`DELETE /stock/${ENTRY_ID}/costs/${COST_ID}`]: { status: 200, body: entry() },
      'GET /stock?status=open&q=&page=1': { status: 200, body: list([]) },
    });
    renderApp(`/app/estoque/${ENTRY_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Excluir Pintura do para-choque' }));
    expect(calls.some((c) => c.key.startsWith('DELETE'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar exclusão' }));
    expect(await screen.findByText('Nenhum custo lançado.')).toBeTruthy();
  });

  it('hides add, edit and delete once the vehicle is sold', async () => {
    mockApi({
      ...ME,
      [`GET /stock/${ENTRY_ID}`]: { status: 200, body: { ...withCost, status: 'sold' } },
    });
    renderApp(`/app/estoque/${ENTRY_ID}`);
    expect(
      await screen.findByText('Veículo vendido: os custos não podem mais ser alterados.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Adicionar custo' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Editar|Excluir/ })).toBeNull();
  });
});

describe('RENAVE documents', () => {
  const DOCS: RenaveDocumentsResponse = {
    crvNumber: '01234567890',
    crvSecurityCode: '98765432101',
    hasCrvSecurityCode: true,
    sellerSignatureKind: 'electronic',
    sellerSignedAt: '2026-11-20T14:30',
    entryCheckKind: 'inspection',
    entryCheckReference: 'LAUDO-0001',
    entryCheckOn: '2026-11-21',
  };
  const withDocs = (documents: RenaveDocumentsResponse) =>
    entry({ acquisition: { ...entry().acquisition!, documents } });

  it('lists what is missing for the RENAVE', async () => {
    mockApi({ ...ME, [`GET /stock/${ENTRY_ID}`]: { status: 200, body: entry() } });
    renderApp(`/app/estoque/${ENTRY_ID}`);
    expect(await screen.findByRole('heading', { name: 'Dados para o RENAVE' })).toBeTruthy();
    // A nota de entrada já está completa no exemplo; faltam os outros 4.
    expect(screen.getByText('Faltam 4 itens para o registro no RENAVE.')).toBeTruthy();
    const items = screen.getByRole('list', { name: 'Itens do RENAVE' });
    expect(items.textContent).toContain('Feito:Nota de entrada (chave e número)');
    expect(items.textContent).toContain('Falta:Número do CRV');
  });

  it('masks the security code until the owner asks to see it', async () => {
    mockApi({ ...ME, [`GET /stock/${ENTRY_ID}`]: { status: 200, body: withDocs(DOCS) } });
    renderApp(`/app/estoque/${ENTRY_ID}`);
    expect(await screen.findByText('Tudo pronto para o registro no RENAVE.')).toBeTruthy();
    expect(screen.getByText('Assinatura eletrônica, 20/11/2026 14:30')).toBeTruthy();
    expect(screen.getByText('Vistoria, LAUDO-0001, 21/11/2026')).toBeTruthy();
    expect(screen.queryByText('98765432101')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar' }));
    expect(screen.getByText('98765432101')).toBeTruthy();
  });

  it('fills in the documents and sends only digits', async () => {
    const calls = mockApi({
      ...ME,
      [`GET /stock/${ENTRY_ID}`]: { status: 200, body: entry() },
      [`PUT /stock/${ENTRY_ID}/documents`]: { status: 200, body: withDocs(DOCS) },
      'GET /stock?status=open&q=&page=1': { status: 200, body: list([]) },
    });
    renderApp(`/app/estoque/${ENTRY_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Preencher dados' }));
    fill('Número do CRV', '0123.4567.890');
    fill('Código de segurança do CRV', '98765432101');
    fill('Como o vendedor assinou', 'electronic');
    fill('Data e hora da assinatura', '2026-11-20T14:30');
    fill('Conferência na entrada', 'inspection');
    fill('Protocolo ou nº do laudo', 'LAUDO-0001');
    fill('Data da conferência', '2026-11-21');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar dados' }));

    expect(await screen.findByText('Tudo pronto para o registro no RENAVE.')).toBeTruthy();
    expect(calls.find((c) => c.key === `PUT /stock/${ENTRY_ID}/documents`)?.body).toEqual({
      // A nota de entrada já salva vai junto (o PUT substitui tudo).
      invoiceKey: '52060433009911002506550120000007800267301615',
      invoiceNumber: '780',
      invoiceSeries: '1',
      invoiceIssuer: 'store',
      crvNumber: '01234567890',
      crvSecurityCode: '98765432101',
      sellerSignatureKind: 'electronic',
      sellerSignedAt: '2026-11-20T14:30',
      entryCheckKind: 'inspection',
      entryCheckReference: 'LAUDO-0001',
      entryCheckOn: '2026-11-21',
    });
  });

  it('fills in the entry invoice after the purchase', async () => {
    const noInvoice = entry({
      acquisition: {
        ...entry().acquisition!,
        invoiceKey: null,
        invoiceNumber: null,
        invoiceSeries: null,
        invoiceIssuer: null,
      },
    });
    const calls = mockApi({
      ...ME,
      [`GET /stock/${ENTRY_ID}`]: { status: 200, body: noInvoice },
      [`PUT /stock/${ENTRY_ID}/documents`]: { status: 200, body: entry() },
      'GET /stock?status=open&q=&page=1': { status: 200, body: list([]) },
    });
    renderApp(`/app/estoque/${ENTRY_ID}`);
    expect(await screen.findByText('Faltam 5 itens para o registro no RENAVE.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Preencher dados' }));
    fill('Chave de acesso', '5206 0433 0099 1100 2506 5501 2000 0007 8002 6730 1615');
    fill('Número', '780');
    fill('Série', '1');
    fill('Quem emitiu', 'store');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar dados' }));

    expect(await screen.findByText('Faltam 4 itens para o registro no RENAVE.')).toBeTruthy();
    expect(calls.find((c) => c.key === `PUT /stock/${ENTRY_ID}/documents`)?.body).toMatchObject({
      invoiceKey: '52060433009911002506550120000007800267301615',
      invoiceNumber: '780',
      invoiceSeries: '1',
      invoiceIssuer: 'store',
      crvNumber: null,
    });
  });

  it('validates before calling the API', async () => {
    const calls = mockApi({ ...ME, [`GET /stock/${ENTRY_ID}`]: { status: 200, body: entry() } });
    renderApp(`/app/estoque/${ENTRY_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Preencher dados' }));
    fill('Número do CRV', 'ABC');
    fill('Como o vendedor assinou', 'notarized');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar dados' }));
    expect(await screen.findByText('Número do CRV inválido (só números)')).toBeTruthy();
    expect(screen.getByText('Informe a data do reconhecimento de firma')).toBeTruthy();
    expect(calls.some((c) => c.key.startsWith('PUT'))).toBe(false);
  });

  it('can no longer be edited once the vehicle is sold', async () => {
    mockApi({
      ...ME,
      [`GET /stock/${ENTRY_ID}`]: { status: 200, body: { ...entry(), status: 'sold' } },
    });
    renderApp(`/app/estoque/${ENTRY_ID}`);
    expect(await screen.findByRole('heading', { name: 'Dados para o RENAVE' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Preencher dados' })).toBeNull();
  });

  it('a seller sees the checklist but not the code, and cannot edit', async () => {
    mockApi({
      'GET /auth/me': { status: 200, body: { ...fakeMe(), role: 'seller' } },
      [`GET /stock/${ENTRY_ID}`]: {
        status: 200,
        body: withDocs({ ...DOCS, crvSecurityCode: null }),
      },
    });
    renderApp(`/app/estoque/${ENTRY_ID}`);
    expect(await screen.findByText('Informado (só o dono vê)')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Mostrar' })).toBeNull();
    expect(screen.queryByRole('button', { name: /dados/ })).toBeNull();
  });
});

describe('what a seller sees in the stock', () => {
  const SELLER_ME = { 'GET /auth/me': { status: 200, body: { ...fakeMe(), role: 'seller' } } };

  it('no purchase entry button, no purchase amount and no costs section', async () => {
    // O servidor já manda os custos vazios para o vendedor.
    const forSeller = entry({
      acquisition: { ...entry().acquisition!, amount: null },
      preparationTotal: null,
      totalCost: null,
      costs: [],
    });
    mockApi({
      ...SELLER_ME,
      'GET /stock?status=open&q=&page=1': { status: 200, body: list([forSeller]) },
      [`GET /stock/${ENTRY_ID}`]: { status: 200, body: forSeller },
    });
    renderApp('/app/estoque');
    expect(await screen.findByText('Volkswagen Gol 1.0 MPI')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Entrada por compra' })).toBeNull();

    fireEvent.click(screen.getByRole('link', { name: /Volkswagen Gol/ }));
    expect(await screen.findByRole('heading', { name: 'Volkswagen Gol 1.0 MPI' })).toBeTruthy();
    expect(screen.getByText('R$ 52.900,00')).toBeTruthy(); // preço anunciado
    expect(screen.queryByText('Valor da compra')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Custos de preparação' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Vender' })).toBeTruthy();
  });

  it('the purchase entry page explains it is for the owner', async () => {
    mockApi(SELLER_ME);
    renderApp('/app/estoque/entrada');
    expect(
      await screen.findByText('Só o dono da loja dá entrada de veículos por compra.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Dar entrada' })).toBeNull();
  });
});
