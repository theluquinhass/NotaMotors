import { describe, expect, it } from 'vitest';
import { FakeFiscalIssuer } from './fake-issuer.js';
import type { SaleInvoiceDraft } from './issuer.js';
import { PendingFiscalRules, RULES_PENDING_MESSAGE, type FiscalRules } from './rules.js';

// Dados fictícios; os códigos aqui são marcadores de teste, não códigos fiscais reais.
const invoice: SaleInvoiceDraft = {
  issuer: { cnpj: '12ABC34501DE35', stateRegistration: '123456789', uf: 'RN' },
  recipient: {
    kind: 'person',
    document: '52998224725',
    name: 'Comprador Fictício',
    stateRegistration: null,
    address: {
      street: 'Rua Fictícia',
      number: '100',
      district: 'Centro',
      city: 'Parelhas',
      cityIbgeCode: null,
      uf: 'RN',
      postalCode: null,
    },
  },
  vehicle: {
    description: 'Volkswagen Gol 1.0',
    chassis: '9BWZZZ377VT004251',
    renavam: '00639884962',
    plate: 'ABC1234',
    manufactureYear: 2019,
    modelYear: 2020,
    usedGood: true,
  },
  amount: 5_290_000,
  soldOn: '2026-12-01',
  codes: {
    operationNature: 'TESTE',
    cfop: 'TESTE',
    ncm: 'TESTE',
    icmsOrigin: 'TESTE',
    icmsSituation: 'TESTE',
    pisSituation: 'TESTE',
    cofinsSituation: 'TESTE',
    ibsCbsSituation: 'TESTE',
    ibsCbsClassification: 'TESTE',
    purpose: -1,
    finalConsumer: -1,
    buyerPresence: -1,
    freightMode: -1,
    recipientStateRegistrationIndicator: -1,
  },
};

describe('FakeFiscalIssuer', () => {
  it('authorizes and never creates two notes for the same reference', async () => {
    const issuer = new FakeFiscalIssuer();
    const a = await issuer.issue({ reference: 'r1', environment: 'homologation', invoice });
    const b = await issuer.issue({ reference: 'r1', environment: 'homologation', invoice });
    expect(a.status).toBe('authorized');
    expect(a.accessKey).toHaveLength(44);
    expect(b).toEqual(a);
    expect(issuer.calls).toBe(1);
  });

  it('can reject, stay processing and fail on the network', async () => {
    const issuer = new FakeFiscalIssuer('rejected');
    expect(
      (await issuer.issue({ reference: 'r1', environment: 'homologation', invoice })).status,
    ).toBe('rejected');
    issuer.willRespond('processing');
    expect(
      (await issuer.issue({ reference: 'r2', environment: 'homologation', invoice })).status,
    ).toBe('processing');
    expect(issuer.finish('r2', 'authorized').status).toBe('authorized');
    expect((await issuer.getStatus('r2'))?.status).toBe('authorized');
    issuer.willRespond('network_error');
    await expect(
      issuer.issue({ reference: 'r3', environment: 'homologation', invoice }),
    ).rejects.toThrow('Falha de rede simulada');
    expect(await issuer.getStatus('r3')).toBeNull();
  });

  it('refuses production', async () => {
    const issuer = new FakeFiscalIssuer();
    await expect(
      issuer.issue({ reference: 'r1', environment: 'production', invoice }),
    ).rejects.toThrow('só aceita homologação');
  });
});

describe('FakeFiscalIssuer cancel', () => {
  const reason = 'Venda desfeita a pedido do comprador';

  it('cancels an authorized note once; refuses what is not authorized', async () => {
    const issuer = new FakeFiscalIssuer();
    await issuer.issue({ reference: 'r1', environment: 'homologation', invoice });
    expect(
      (await issuer.cancel({ reference: 'r1', environment: 'homologation', reason })).status,
    ).toBe('cancelled');
    expect((await issuer.getStatus('r1'))?.status).toBe('cancelled');
    expect(
      (await issuer.cancel({ reference: 'nada', environment: 'homologation', reason })).status,
    ).toBe('rejected');
  });

  it('can lose the answer after cancelling (network), like a real provider', async () => {
    const issuer = new FakeFiscalIssuer();
    await issuer.issue({ reference: 'r1', environment: 'homologation', invoice });
    issuer.willCancel('network_error');
    await expect(
      issuer.cancel({ reference: 'r1', environment: 'homologation', reason }),
    ).rejects.toThrow('Falha de rede simulada');
    expect((await issuer.getStatus('r1'))?.status).toBe('cancelled');
  });
});

describe('FakeFiscalIssuer correct', () => {
  const text = 'Correção do complemento do endereço do destinatário';

  it('numbers the letters of an authorized note; refuses an unknown note', async () => {
    const issuer = new FakeFiscalIssuer();
    await issuer.issue({ reference: 'r1', environment: 'homologation', invoice });
    const first = await issuer.correct({ reference: 'r1', environment: 'homologation', text });
    const second = await issuer.correct({ reference: 'r1', environment: 'homologation', text });
    expect([first.sequence, second.sequence]).toEqual([1, 2]);
    expect(
      (await issuer.correct({ reference: 'nada', environment: 'homologation', text })).status,
    ).toBe('rejected');
  });
});

describe('PendingFiscalRules', () => {
  it('never returns codes until an accountant validates the rules', () => {
    const rules: FiscalRules = new PendingFiscalRules();
    expect(
      rules.codesFor({
        uf: 'RN',
        taxRegime: 'simples',
        usedGood: true,
        soldOn: '2026-12-01',
        buyer: { kind: 'person', hasStateRegistration: false },
      }),
    ).toEqual({ validated: false, reason: RULES_PENDING_MESSAGE });
  });
});
