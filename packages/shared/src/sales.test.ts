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
        { method: 'pix', amount: 1_000_000, notes: null },
        { method: 'financing', amount: 4_290_000, notes: 'Banco fictício' },
      ],
    });
    expect(saleCreateInputSchema.parse(s)).toEqual(s);
  });

  it('rejects trade-in for now, zero amounts and a missing buyer', () => {
    const issues = saleCreateInputSchema
      .safeParse({
        ...base,
        buyerPartyId: '',
        payments: [{ method: 'trade_in', amount: '0' }],
      })
      .error?.issues.map((i) => [i.path.join('.'), i.message]);
    expect(issues).toEqual([
      ['buyerPartyId', 'Escolha o comprador'],
      ['payments.0.method', 'Escolha a forma de pagamento'],
      ['payments.0.amount', 'Informe o valor'],
    ]);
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
