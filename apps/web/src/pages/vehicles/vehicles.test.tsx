import type { VehicleListResponse, VehicleResponse } from '@notamotors/shared';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeMe, mockApi, renderApp } from '../../test/render-app';

afterEach(() => {
  vi.unstubAllGlobals();
});

const ME = { 'GET /auth/me': { status: 200, body: fakeMe() } };

// Dados fictícios.
function vehicle(overrides: Partial<VehicleResponse> = {}): VehicleResponse {
  return {
    id: '01a21cdf-0000-7000-8000-000000000011',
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
    createdAt: '2026-11-30T00:00:00.000Z',
    updatedAt: '2026-11-30T00:00:00.000Z',
    ...overrides,
  };
}

const list = (items: VehicleResponse[], total = items.length): VehicleListResponse => ({
  items,
  total,
  page: 1,
  pageSize: 20,
});

function fill(label: string, value: string) {
  const el = screen.getByLabelText(label);
  fireEvent.input(el, { target: { value } });
  fireEvent.change(el, { target: { value } });
}

async function fillValidCar() {
  await screen.findByRole('heading', { name: 'Novo veículo' });
  fill('Chassi', '9bwzzz377vt004251');
  fill('Placa', 'abc-1234');
  fill('Marca', 'Volkswagen');
  fill('Modelo', 'Gol');
  fill('Ano de fabricação', '2019');
  fill('Ano do modelo', '2020');
}

describe('vehicles list', () => {
  it('shows vehicles with category, years, plate and color', async () => {
    mockApi({
      ...ME,
      'GET /vehicles?q=&page=1': {
        status: 200,
        body: list([
          vehicle(),
          vehicle({
            id: '01a21cdf-0000-7000-8000-000000000012',
            category: 'motorcycle',
            brand: 'Honda',
            model: 'CG 160',
            version: null,
            plate: 'MOT1D23',
            color: null,
            manufactureYear: 2024,
            modelYear: 2024,
          }),
        ]),
      },
    });
    renderApp('/app/veiculos');
    expect(await screen.findByText('Volkswagen Gol 1.0 MPI')).toBeTruthy();
    expect(screen.getByText('Carro · 2019/2020 · ABC-1234 · Prata')).toBeTruthy();
    expect(screen.getByText('Moto · 2024/2024 · MOT1D23')).toBeTruthy();
  });

  it('shows an empty state and searches through the URL', async () => {
    mockApi({
      ...ME,
      'GET /vehicles?q=&page=1': { status: 200, body: list([]) },
      'GET /vehicles?q=gol&page=1': { status: 200, body: list([]) },
    });
    const router = renderApp('/app/veiculos');
    expect(await screen.findByText('Nenhum veículo cadastrado ainda.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Buscar por placa, chassi, RENAVAM, marca ou modelo'), {
      target: { value: 'gol' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));

    expect(await screen.findByText('Nenhum veículo encontrado para “gol”.')).toBeTruthy();
    expect(router.state.location.search).toBe('?q=gol');
  });

  it('is linked from the main menu', async () => {
    mockApi({ ...ME, 'GET /vehicles?q=&page=1': { status: 200, body: list([]) } });
    const router = renderApp('/app/pessoas');
    fireEvent.click(await screen.findByRole('link', { name: 'Veículos' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/app/veiculos'));
  });
});

describe('vehicle form', () => {
  it('creates a car and sends normalized data', async () => {
    const calls = mockApi({
      ...ME,
      'POST /vehicles': { status: 201, body: vehicle() },
      'GET /vehicles?q=&page=1': { status: 200, body: list([vehicle()]) },
    });
    const router = renderApp('/app/veiculos/novo');
    await fillValidCar();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/app/veiculos'));
    const body = calls.find((c) => c.key === 'POST /vehicles')?.body as Record<string, unknown>;
    expect(body).toMatchObject({
      category: 'car',
      chassis: '9BWZZZ377VT004251',
      plate: 'ABC1234',
      renavam: null,
      manufactureYear: 2019,
      modelYear: 2020,
      fuel: null,
    });
  });

  it('validates chassis, RENAVAM and years before calling the API', async () => {
    const calls = mockApi(ME);
    renderApp('/app/veiculos/novo');
    await fillValidCar();
    fill('Chassi', 'CURTO');
    fill('RENAVAM', '00639884961');
    fill('Ano do modelo', '2023');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(
      await screen.findByText('Chassi deve ter 17 letras e números (sem I, O e Q)'),
    ).toBeTruthy();
    expect(screen.getByText('RENAVAM inválido')).toBeTruthy();
    expect(screen.getByText('Ano do modelo deve ser o de fabricação ou o seguinte')).toBeTruthy();
    expect(calls.some((c) => c.key === 'POST /vehicles')).toBe(false);
  });

  it('shows a duplicate RENAVAM on the RENAVAM field', async () => {
    mockApi({
      ...ME,
      'POST /vehicles': {
        status: 409,
        body: { message: 'Já existe um veículo com este RENAVAM nesta loja' },
      },
    });
    renderApp('/app/veiculos/novo');
    await fillValidCar();
    fill('RENAVAM', '00639884962');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(
      await screen.findByText('Já existe um veículo com este RENAVAM nesta loja'),
    ).toBeTruthy();
    expect(screen.getByLabelText('RENAVAM').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText('Chassi').getAttribute('aria-invalid')).toBeNull();
  });

  it('loads an existing vehicle for editing', async () => {
    const v = vehicle();
    mockApi({ ...ME, [`GET /vehicles/${v.id}`]: { status: 200, body: v } });
    renderApp(`/app/veiculos/${v.id}`);
    expect(await screen.findByRole('heading', { name: 'Editar veículo' })).toBeTruthy();
    await waitFor(() =>
      expect((screen.getByLabelText('Placa') as HTMLInputElement).value).toBe('ABC-1234'),
    );
    expect((screen.getByLabelText('Ano do modelo') as HTMLInputElement).value).toBe('2020');
    expect((screen.getByLabelText('Combustível') as HTMLSelectElement).value).toBe('flex');
  });

  it('shows "not found" for a vehicle from another store or a wrong id', async () => {
    mockApi({
      ...ME,
      'GET /vehicles/outro-id': { status: 404, body: { message: 'Veículo não encontrado' } },
    });
    renderApp('/app/veiculos/outro-id');
    expect(await screen.findByRole('heading', { name: 'Veículo não encontrado' })).toBeTruthy();
  });
});
