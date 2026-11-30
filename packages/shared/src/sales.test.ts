import { describe, expect, it } from 'vitest';
import { saleCancelInputSchema, saleCreateInputSchema, saleInvoiceInputSchema } from './sales.js';

const ENTRY_ID = '01a21cdf-0000-7000-8000-000000000021';
const BUYER_ID = '01a21cdf-0000-7000-8000-000000000002';

const base = {
  stockEntryId: ENTRY_ID,
  buyerPartyId: BUYER_ID,
  soldOn: '2026-11-30',
  price: '52.900,00',
  payments: [
    { method: 'pix', amount: '10.000' },
    { method: 'financing', amount: '42.900,00', notes: 'Banco fictício' },
  ],
};

describe('saleCreateInputSchema', () => {
  it('parses prices and payments typed in reais; empty salesperson means the logged user', () => {
    const s = saleCreateInputSchema.parse({ ...base, salespersonUserId: '' });
    expect(s).toMatchObject({
      price: 5_290_000,
      salespersonUserId: null,
      payments: [
        { method: 'pix', amount: 1_000_000, tradeIn: null, notes: null },
        { method: 'financing', amount: 4_290_000, tradeIn: null, notes: 'Banco fictício' },
      ],
    });
    expect(saleCreateInputSchema.parse(s)).toEqual(s);
  });

  it('rejects zero amounts, a missing buyer and a trade-in without vehicle', () => {
    const issues = saleCreateInputSchema
      .safeParse({
        ...base,
        buyerPartyId: '',
        payments: [{ method: 'trade_in', amount: '0' }],
      })
      .error?.issues.map((i) => [i.path.join('.'), i.message]);
    expect(issues).toEqual([
      ['buyerPartyId', 'Escolha o comprador'],
      ['payments.0.amount', 'Informe o valor'],
      ['payments.0.tradeIn', 'Informe o veículo recebido na troca'],
    ]);
    const noVehicle = saleCreateInputSchema
      .safeParse({ ...base, payments: [{ method: 'trade_in', amount: '20.000' }] })
      .error?.issues.map((i) => [i.path.join('.'), i.message]);
    expect(noVehicle).toEqual([['payments.0.tradeIn', 'Informe o veículo recebido na troca']]);
  });

  it('accepts a trade-in with a new vehicle or an existing one, never both', () => {
    const vehicle = {
      category: 'car',
      chassis: '9bwzzz377vt004251',
      brand: 'Fiat',
      model: 'Uno',
      manufactureYear: '2012',
      modelYear: '2013',
    };
    const s = saleCreateInputSchema.parse({
      ...base,
      payments: [{ method: 'trade_in', amount: '20.000', tradeIn: { vehicle, km: '98000' } }],
    });
    expect(s.payments[0]).toMatchObject({
      method: 'trade_in',
      amount: 2_000_000,
      tradeIn: { vehicleId: null, km: 98000, vehicle: { chassis: '9BWZZZ377VT004251' } },
    });
    expect(saleCreateInputSchema.parse(s)).toEqual(s);

    const both = saleCreateInputSchema.safeParse({
      ...base,
      payments: [
        { method: 'trade_in', amount: '1', tradeIn: { vehicle, vehicleId: ENTRY_ID, km: 0 } },
      ],
    });
    expect(both.error?.issues[0]?.message).toBe(
      'Escolha um veículo cadastrado ou cadastre o veículo da troca',
    );
  });

  it('drops trade-in data from other payment methods', () => {
    const s = saleCreateInputSchema.parse({
      ...base,
      payments: [{ method: 'pix', amount: '1', tradeIn: { vehicleId: ENTRY_ID, km: 0 } }],
    });
    expect(s.payments[0]!.tradeIn).toBeNull();
  });
});

describe('other sale schemas', () => {
  it('requires a cancellation reason', () => {
    expect(saleCancelInputSchema.safeParse({ reason: ' ' }).error?.issues[0]?.message).toBe(
      'Informe o motivo do cancelamento',
    );
  });

  it('validates the external invoice key; empty clears it', () => {
    expect(
      saleInvoiceInputSchema.parse({
        externalInvoiceKey: '5206 0433 0099 1100 2506 5501 2000 0007 8002 6730 1615',
      }),
    ).toEqual({ externalInvoiceKey: '52060433009911002506550120000007800267301615' });
    expect(saleInvoiceInputSchema.parse({ externalInvoiceKey: '' })).toEqual({
      externalInvoiceKey: null,
    });
    expect(saleInvoiceInputSchema.safeParse({ externalInvoiceKey: '123' }).success).toBe(false);
  });
});
