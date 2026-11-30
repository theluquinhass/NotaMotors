import { describe, expect, it } from 'vitest';
import {
  preparationCostInputSchema,
  sellerFiscalType,
  stockPurchaseInputSchema,
  stockReserveInputSchema,
} from './stock.js';

const VEHICLE_ID = '01a21cdf-0000-7000-8000-000000000011';
const SELLER_ID = '01a21cdf-0000-7000-8000-000000000001';

const base = {
  vehicleId: VEHICLE_ID,
  sellerPartyId: SELLER_ID,
  acquiredOn: '2026-11-28',
  amount: '45.000,00',
  entryDate: '2026-11-29',
  entryKm: '52000',
};

const errors = (input: unknown) =>
  stockPurchaseInputSchema.safeParse(input).error?.issues.map((i) => [i.path.join('.'), i.message]);

describe('stockPurchaseInputSchema', () => {
  it('parses amounts typed in reais into cents and empty optional fields into null', () => {
    const p = stockPurchaseInputSchema.parse({
      ...base,
      askingPrice: '',
      invoiceKey: '5206 0433 0099 1100 2506 5501 2000 0007 8002 6730 1615',
      invoiceIssuer: '',
    });
    expect(p).toMatchObject({
      vehicleId: VEHICLE_ID,
      vehicle: null,
      amount: 4_500_000,
      entryKm: 52000,
      askingPrice: null,
      invoiceKey: '52060433009911002506550120000007800267301615',
      invoiceIssuer: null,
    });
  });

  it('is idempotent: parsing its own output gives the same result (front → API)', () => {
    const once = stockPurchaseInputSchema.parse({ ...base, askingPrice: '52.900,00' });
    expect(stockPurchaseInputSchema.parse(once)).toEqual(once);
  });

  it('accepts a new vehicle instead of an existing one, never both or none', () => {
    const vehicle = {
      category: 'car',
      chassis: '9BWZZZ377VT004251',
      brand: 'Volkswagen',
      model: 'Gol',
      manufactureYear: 2019,
      modelYear: 2020,
    };
    expect(
      stockPurchaseInputSchema.parse({ ...base, vehicleId: null, vehicle }).vehicle,
    ).toMatchObject({
      chassis: '9BWZZZ377VT004251',
    });
    const msg = 'Escolha um veículo cadastrado ou cadastre um novo';
    expect(errors({ ...base, vehicle })).toEqual([['vehicleId', msg]]);
    expect(errors({ ...base, vehicleId: null })).toEqual([['vehicleId', msg]]);
  });

  it('rejects zero or invalid amounts, bad dates and entry before purchase', () => {
    expect(errors({ ...base, amount: '0' })).toEqual([['amount', 'Informe o valor da compra']]);
    expect(errors({ ...base, amount: 'abc' })).toEqual([['amount', 'Informe o valor da compra']]);
    expect(errors({ ...base, amount: 1.5 })).toEqual([['amount', 'Informe o valor da compra']]);
    expect(errors({ ...base, acquiredOn: '2026-02-30' })).toEqual([
      ['acquiredOn', 'Data da compra inválida'],
    ]);
    expect(errors({ ...base, entryDate: '2026-11-27' })).toEqual([
      ['entryDate', 'A entrada não pode ser antes da compra'],
    ]);
  });

  it('rejects an invalid asking price and invoice key', () => {
    expect(errors({ ...base, askingPrice: 'abc' })?.[0]?.[0]).toBe('askingPrice');
    expect(errors({ ...base, invoiceKey: '123' })).toEqual([
      ['invoiceKey', 'Chave da nota inválida (44 números)'],
    ]);
  });
});

describe('sellerFiscalType', () => {
  const person = {
    kind: 'person' as const,
    document: '52998224725',
    isMei: false,
    companyTaxRegime: null,
  };

  it('copies the fiscal type of the seller', () => {
    expect(sellerFiscalType(person)).toEqual({ ok: true, type: 'person' });
    const company = { ...person, kind: 'company' as const, document: '12ABC34501DE35' };
    expect(sellerFiscalType({ ...company, isMei: true })).toEqual({ ok: true, type: 'mei' });
    expect(sellerFiscalType({ ...company, companyTaxRegime: 'simples' })).toEqual({
      ok: true,
      type: 'company_simples',
    });
    expect(sellerFiscalType({ ...company, companyTaxRegime: 'regular' })).toEqual({
      ok: true,
      type: 'company_regular',
    });
  });

  it('requires the document and, for a company, the tax regime', () => {
    expect(sellerFiscalType({ ...person, document: null }).ok).toBe(false);
    expect(sellerFiscalType({ ...person, kind: 'company', document: '12ABC34501DE35' })).toEqual({
      ok: false,
      message: 'Informe o regime tributário do vendedor (PJ) antes de registrar a compra',
    });
  });
});

describe('stockReserveInputSchema', () => {
  it('requires the party; empty deadline and note become null', () => {
    expect(stockReserveInputSchema.parse({ partyId: SELLER_ID, until: '', note: ' ' })).toEqual({
      partyId: SELLER_ID,
      until: null,
      note: null,
    });
    expect(stockReserveInputSchema.safeParse({ partyId: '' }).error?.issues[0]?.message).toBe(
      'Escolha para quem é a reserva',
    );
    expect(
      stockReserveInputSchema.safeParse({ partyId: SELLER_ID, until: '2026-13-01' }).error
        ?.issues[0]?.message,
    ).toBe('Prazo inválido');
  });
});

describe('preparationCostInputSchema', () => {
  it('parses a cost typed in reais; empty supplier and notes become null', () => {
    const c = preparationCostInputSchema.parse({
      category: 'bodywork',
      description: ' Pintura do para-choque ',
      amount: '850,00',
      incurredOn: '2026-11-25',
      supplierPartyId: '',
      notes: '',
    });
    expect(c).toEqual({
      category: 'bodywork',
      description: 'Pintura do para-choque',
      amount: 85_000,
      incurredOn: '2026-11-25',
      supplierPartyId: null,
      notes: null,
    });
    expect(preparationCostInputSchema.parse(c)).toEqual(c);
  });

  it('requires category, description and a positive amount', () => {
    const issues = preparationCostInputSchema
      .safeParse({ category: '', description: '', amount: '0', incurredOn: '2026-11-25' })
      .error?.issues.map((i) => [i.path.join('.'), i.message]);
    expect(issues).toEqual([
      ['category', 'Escolha a categoria'],
      ['description', 'Descreva o custo'],
      ['amount', 'Informe o valor'],
    ]);
  });
});
