import { describe, expect, it } from 'vitest';
import {
  EMPTY_RENAVE_DOCUMENTS,
  renaveChecklist,
  renaveDocumentsInputSchema,
  type RenaveDocumentsResponse,
} from './renave-documents.js';
import { stockPurchaseInputSchema } from './stock.js';

const errors = (input: unknown) =>
  renaveDocumentsInputSchema
    .safeParse(input)
    .error?.issues.map((i) => [i.path.join('.'), i.message]);

describe('renaveDocumentsInputSchema', () => {
  it('turns an empty form into nulls', () => {
    expect(
      renaveDocumentsInputSchema.parse({
        crvNumber: '',
        crvSecurityCode: ' ',
        sellerSignatureKind: '',
        sellerSignedAt: '',
        entryCheckKind: '',
        entryCheckReference: '',
        entryCheckOn: '',
      }),
    ).toEqual(EMPTY_RENAVE_DOCUMENTS);
    expect(renaveDocumentsInputSchema.parse({})).toEqual(EMPTY_RENAVE_DOCUMENTS);
  });

  it('keeps only digits in the CRV number and security code', () => {
    const p = renaveDocumentsInputSchema.parse({
      crvNumber: '0123.4567-890',
      crvSecurityCode: '987 654 321',
    });
    expect(p.crvNumber).toBe('01234567890');
    expect(p.crvSecurityCode).toBe('987654321');
    expect(errors({ crvNumber: 'ABC123' })).toEqual([
      ['crvNumber', 'Número do CRV inválido (só números)'],
    ]);
    expect(errors({ crvSecurityCode: '1'.repeat(21) })).toEqual([
      ['crvSecurityCode', 'Código de segurança inválido (só números)'],
    ]);
  });

  it('asks for date and time on electronic signatures and only the date when notarized', () => {
    expect(
      renaveDocumentsInputSchema.parse({
        sellerSignatureKind: 'electronic',
        sellerSignedAt: '2026-11-20T14:30',
      }).sellerSignedAt,
    ).toBe('2026-11-20T14:30');
    expect(
      renaveDocumentsInputSchema.parse({
        sellerSignatureKind: 'notarized',
        sellerSignedAt: '2026-11-20',
      }).sellerSignedAt,
    ).toBe('2026-11-20');
    expect(errors({ sellerSignatureKind: 'electronic', sellerSignedAt: '2026-11-20' })).toEqual([
      ['sellerSignedAt', 'Data e hora inválidas'],
    ]);
    expect(errors({ sellerSignatureKind: 'notarized', sellerSignedAt: '2026-02-30' })).toEqual([
      ['sellerSignedAt', 'Data inválida'],
    ]);
    expect(errors({ sellerSignatureKind: 'electronic' })).toEqual([
      ['sellerSignedAt', 'Informe a data e a hora da assinatura'],
    ]);
    expect(errors({ sellerSignedAt: '2026-11-20' })).toEqual([
      ['sellerSignatureKind', 'Escolha como o vendedor assinou'],
    ]);
  });

  it('requires the check kind when its reference or date is filled', () => {
    expect(errors({ entryCheckReference: 'LAUDO-123' })).toEqual([
      ['entryCheckKind', 'Escolha se foi identificação prévia ou vistoria'],
    ]);
    expect(errors({ entryCheckKind: 'inspection', entryCheckOn: '2026-13-01' })).toEqual([
      ['entryCheckOn', 'Data inválida'],
    ]);
    expect(
      renaveDocumentsInputSchema.parse({
        entryCheckKind: 'inspection',
        entryCheckReference: ' LAUDO-123 ',
        entryCheckOn: '2026-11-21',
      }),
    ).toMatchObject({ entryCheckReference: 'LAUDO-123', entryCheckOn: '2026-11-21' });
  });

  it('re-parses its own output unchanged (front and API share it)', () => {
    const once = renaveDocumentsInputSchema.parse({
      crvNumber: '123.456',
      sellerSignatureKind: 'electronic',
      sellerSignedAt: '2026-11-20T14:30',
      entryCheckKind: 'prior_identification',
    });
    expect(renaveDocumentsInputSchema.parse(once)).toEqual(once);
  });

  it('is optional in the purchase input', () => {
    const p = stockPurchaseInputSchema.parse({
      vehicleId: '01a21cdf-0000-7000-8000-000000000011',
      sellerPartyId: '01a21cdf-0000-7000-8000-000000000001',
      acquiredOn: '2026-11-28',
      amount: '45.000,00',
      entryDate: '2026-11-29',
      entryKm: '52000',
    });
    expect(p.documents).toEqual(EMPTY_RENAVE_DOCUMENTS);
  });
});

describe('renaveChecklist', () => {
  const empty: RenaveDocumentsResponse = {
    crvNumber: null,
    crvSecurityCode: null,
    hasCrvSecurityCode: false,
    sellerSignatureKind: null,
    sellerSignedAt: null,
    entryCheckKind: null,
    entryCheckReference: null,
    entryCheckOn: null,
  };

  it('lists everything as missing without data', () => {
    expect(renaveChecklist(null).every((i) => !i.done)).toBe(true);
    expect(
      renaveChecklist({ invoiceKey: null, invoiceNumber: null, documents: empty }).map(
        (i) => i.key,
      ),
    ).toEqual(['invoice', 'sellerSignature', 'entryCheck', 'crvNumber', 'crvSecurityCode']);
  });

  it('marks done what was filled, and counts a hidden security code as informed', () => {
    const items = renaveChecklist({
      invoiceKey: '52060433009911002506550120000007800267301615',
      invoiceNumber: null,
      documents: {
        ...empty,
        crvNumber: '123',
        hasCrvSecurityCode: true,
        sellerSignatureKind: 'notarized',
        sellerSignedAt: '2026-11-20',
      },
    });
    expect(Object.fromEntries(items.map((i) => [i.key, i.done]))).toEqual({
      invoice: false,
      sellerSignature: true,
      entryCheck: false,
      crvNumber: true,
      crvSecurityCode: true,
    });
  });
});
