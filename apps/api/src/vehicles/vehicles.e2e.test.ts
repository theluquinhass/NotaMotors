import type { VehicleListResponse, VehicleResponse } from '@notamotors/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fakeChassis,
  fakeRenavam,
  signedUpOwner,
  startApi,
  type TestApi,
} from '../../test/http.js';
import { createDatabase, type Database } from '../db/client.js';
import { vehicles } from '../db/schema/index.js';

interface ErrorBody {
  message: string;
  fields?: Record<string, string[]>;
}

type Browser = Awaited<ReturnType<typeof signedUpOwner>>['browser'];

describe('vehicles', () => {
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

  // Dados fictícios.
  async function car(overrides: Record<string, unknown> = {}) {
    return {
      category: 'car',
      chassis: fakeChassis(),
      renavam: await fakeRenavam(),
      plate: 'TST1A23',
      brand: 'Volkswagen',
      model: 'Gol',
      version: '1.0 MPI',
      manufactureYear: 2019,
      modelYear: 2020,
      color: 'Prata',
      fuel: 'flex',
      ...overrides,
    };
  }

  async function create(browser: Browser, body: unknown) {
    const res = await browser.post('/vehicles', body);
    return { res, json: (await res.json()) as VehicleResponse & ErrorBody };
  }

  const list = async (browser: Browser, query = '') =>
    (await (await browser.get(`/vehicles${query}`)).json()) as VehicleListResponse;

  it('creates a vehicle with normalized chassis and plate', async () => {
    const { browser, storeId } = await signedUpOwner(api.baseUrl);
    const chassis = fakeChassis();
    const { res, json } = await create(
      browser,
      await car({ chassis: chassis.toLowerCase(), plate: 'abc-1234' }),
    );

    expect(res.status).toBe(201);
    expect(json).toMatchObject({
      category: 'car',
      chassis,
      plate: 'ABC1234',
      brand: 'Volkswagen',
      manufactureYear: 2019,
      modelYear: 2020,
      fuel: 'flex',
    });
    expect(json).not.toHaveProperty('storeId');

    const [row] = await admin.select().from(vehicles).where(eq(vehicles.id, json.id));
    expect(row!.storeId).toBe(storeId);
  });

  it('accepts a 0 km without plate or RENAVAM', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    const first = await create(browser, await car({ plate: '', renavam: null }));
    const second = await create(browser, await car({ plate: null, renavam: '' }));
    expect([first.res.status, second.res.status]).toEqual([201, 201]);
    expect([first.json.plate, first.json.renavam]).toEqual([null, null]);
  });

  it('rejects invalid data with Portuguese messages', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    const { res, json } = await create(
      browser,
      await car({ chassis: 'CURTO', renavam: '00639884961', modelYear: 2023 }),
    );
    expect(res.status).toBe(400);
    expect(json.fields).toMatchObject({
      chassis: ['Chassi deve ter 17 letras e números (sem I, O e Q)'],
      renavam: ['RENAVAM inválido'],
      modelYear: ['Ano do modelo deve ser o de fabricação ou o seguinte'],
    });
  });

  it('rejects the same chassis or RENAVAM twice in the store, but allows them in another store', async () => {
    const a = await signedUpOwner(api.baseUrl);
    const input = await car();
    expect((await create(a.browser, input)).res.status).toBe(201);

    const sameChassis = await create(a.browser, { ...input, renavam: await fakeRenavam() });
    expect(sameChassis.res.status).toBe(409);
    expect(sameChassis.json.message).toBe('Já existe um veículo com este chassi nesta loja');

    const sameRenavam = await create(a.browser, { ...input, chassis: fakeChassis() });
    expect(sameRenavam.res.status).toBe(409);
    expect(sameRenavam.json.message).toBe('Já existe um veículo com este RENAVAM nesta loja');

    const b = await signedUpOwner(api.baseUrl);
    expect((await create(b.browser, input)).res.status).toBe(201);
  });

  it('updates a vehicle, and a duplicate chassis on update is 409', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    const input = await car();
    const { json } = await create(browser, input);
    const other = await car();
    await create(browser, other);

    const res = await browser.request('PUT', `/vehicles/${json.id}`, { ...input, color: 'Preto' });
    expect(res.status).toBe(200);
    expect(((await res.json()) as VehicleResponse).color).toBe('Preto');

    const dup = await browser.request('PUT', `/vehicles/${json.id}`, {
      ...input,
      chassis: other.chassis,
    });
    expect(dup.status).toBe(409);
  });

  it('lists newest first and searches by brand/model, plate, RENAVAM or the end of the chassis', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    const renavam = await fakeRenavam();
    const chassis = fakeChassis();
    await create(browser, await car({ brand: 'Fiat', model: 'Uno', plate: 'UNO1234' }));
    await create(browser, await car({ brand: 'Honda', model: 'Civic', plate: 'CIV1C23', renavam }));
    await create(browser, await car({ brand: 'Ford', model: 'Ka 100%', plate: null, chassis }));

    const all = await list(browser);
    expect(all.items.map((v) => v.model)).toEqual(['Ka 100%', 'Civic', 'Uno']);
    expect(all.total).toBe(3);

    expect((await list(browser, '?q=honda%20civ')).items.map((v) => v.model)).toEqual(['Civic']);
    expect((await list(browser, '?q=uno-12')).items.map((v) => v.model)).toEqual(['Uno']);
    expect((await list(browser, `?q=${renavam.slice(0, 6)}`)).items.map((v) => v.model)).toEqual([
      'Civic',
    ]);
    expect(
      (await list(browser, `?q=${chassis.slice(-6).toLowerCase()}`)).items.map((v) => v.model),
    ).toEqual(['Ka 100%']);
    // "%" digitado é literal, não curinga.
    expect((await list(browser, '?q=100%25')).items.map((v) => v.model)).toEqual(['Ka 100%']);
  });

  it('paginates 20 per page', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    for (let i = 0; i < 21; i++) {
      await create(browser, await car({ model: `Modelo ${i}`, renavam: null, plate: null }));
    }
    const page2 = await list(browser, '?page=2');
    expect(page2).toMatchObject({ total: 21, page: 2, pageSize: 20 });
    expect(page2.items.map((v) => v.model)).toEqual(['Modelo 0']);
  });

  it('answers 404 for an unknown or malformed id', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    expect((await browser.get('/vehicles/01a21cdf-8354-7899-b050-eac7627aff25')).status).toBe(404);
    expect((await browser.get('/vehicles/nao-e-um-id')).status).toBe(404);
  });

  describe('isolation between stores', () => {
    it('store B cannot list, read or update store A vehicles', async () => {
      const a = await signedUpOwner(api.baseUrl);
      const b = await signedUpOwner(api.baseUrl);
      const input = await car({ model: 'Só da loja A' });
      const { json: vehicleA } = await create(a.browser, input);

      const listB = await list(b.browser);
      expect(listB.items).toEqual([]);
      expect(listB.total).toBe(0);

      expect((await b.browser.get(`/vehicles/${vehicleA.id}`)).status).toBe(404);

      const put = await b.browser.request('PUT', `/vehicles/${vehicleA.id}`, {
        ...input,
        model: 'Alterado pela loja B',
      });
      expect(put.status).toBe(404);

      const [row] = await admin.select().from(vehicles).where(eq(vehicles.id, vehicleA.id));
      expect(row!.model).toBe('Só da loja A');
    });
  });

  it('requires login', async () => {
    const res = await fetch(`${api.baseUrl}/vehicles`);
    expect(res.status).toBe(401);
  });
});
