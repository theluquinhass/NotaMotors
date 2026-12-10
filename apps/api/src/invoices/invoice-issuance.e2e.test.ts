import {
  FakeFiscalIssuer,
  PendingFiscalRules,
  RULES_PENDING_MESSAGE,
  type FiscalRules,
} from '@notamotors/fiscal';
import type { PartyResponse, SaleResponse, StockEntryDetailResponse } from '@notamotors/shared';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fakeChassis,
  fakeCnpj,
  fakeCpf,
  fakeRenavam,
  signedUpOwner,
  startApi,
  type TestApi,
} from '../../test/http.js';
import { AccessService } from '../access/access.service.js';
import type { AuthContext } from '../auth/auth-context.js';
import { createDatabase, type Database } from '../db/client.js';
import { invoiceIssuances, storeCertificates, stores, subscriptions } from '../db/schema/index.js';
import { withTenant } from '../db/tenant.js';
import { InvoiceIssuanceService } from './invoice-issuance.service.js';
import { fiscalIssuerFromEnv } from './invoices.module.js';

/**
 * Regras "validadas" só para o teste. Os valores são marcadores, não códigos fiscais reais
 * (nada de CFOP/NCM/CST inventado: CLAUDE.md, "Regras fiscais").
 */
const testRules: FiscalRules = {
  codesFor: () => ({
    validated: true,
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
  }),
};

describe('invoice issuance (fake issuer)', () => {
  let api: TestApi;
  let admin: Database;
  let app: Database; // papel da API, sujeito ao RLS

  beforeAll(async () => {
    api = await startApi();
    admin = createDatabase(process.env.DATABASE_ADMIN_URL ?? '');
    app = createDatabase(process.env.DATABASE_URL ?? '');
  });

  afterAll(async () => {
    await api.close();
    await admin.$client.end();
    await app.$client.end();
  });

  const service = (issuer = new FakeFiscalIssuer(), rules: FiscalRules = testRules) => ({
    issuer,
    svc: new InvoiceIssuanceService(app, issuer, rules, new AccessService(app)),
  });

  /** Loja com uma venda (confirmada por padrão). Dados fictícios. */
  async function storeWithSale(opts: { confirm?: boolean; buyerWithoutAddress?: boolean } = {}) {
    const owner = await signedUpOwner(api.baseUrl);
    const person = async (name: string, address: Record<string, string> = {}) =>
      (await (
        await owner.browser.post('/parties', {
          kind: 'person',
          document: await fakeCpf(),
          name,
          ...address,
        })
      ).json()) as PartyResponse;
    const supplier = await person('Vendedor Fictício');
    const buyer = await person(
      'Comprador Fictício',
      opts.buyerWithoutAddress
        ? {}
        : { street: 'Rua Fictícia', number: '100', district: 'Centro', city: 'Parelhas', uf: 'RN' },
    );
    const entry = (await (
      await owner.browser.post('/stock/purchases', {
        sellerPartyId: supplier.id,
        vehicle: {
          category: 'car',
          chassis: fakeChassis(),
          renavam: await fakeRenavam(),
          brand: 'Volkswagen',
          model: 'Gol',
          manufactureYear: 2019,
          modelYear: 2020,
        },
        acquiredOn: '2026-11-20',
        entryDate: '2026-11-20',
        entryKm: 52000,
        amount: 4_500_000,
      })
    ).json()) as StockEntryDetailResponse;
    const sale = (await (
      await owner.browser.post('/sales', {
        stockEntryId: entry.id,
        buyerPartyId: buyer.id,
        soldOn: '2026-11-30',
        price: 5_290_000,
        payments: [{ method: 'pix', amount: 5_290_000 }],
      })
    ).json()) as SaleResponse;
    if (opts.confirm !== false) await owner.browser.post(`/sales/${sale.id}/confirm`);
    const auth: AuthContext = {
      sessionId: 'teste',
      userId: owner.userId,
      storeId: owner.storeId,
      role: 'owner',
    };
    return { ...owner, auth, saleId: sale.id };
  }

  /** Assinatura ativa e cadastro fiscal completo, com certificado A1 válido (fictício). */
  async function readyToIssue(storeId: string, certificate: 'valid' | 'expired' = 'valid') {
    const cnpj = await fakeCnpj();
    await admin
      .update(subscriptions)
      .set({ status: 'active', currentPeriodEnd: sql`now() + interval '30 days'` })
      .where(eq(subscriptions.storeId, storeId));
    await admin
      .update(stores)
      .set({ fiscalStatus: 'complete', cnpj, stateRegistration: '200000000', uf: 'RN' })
      .where(eq(stores.id, storeId));
    await admin.insert(storeCertificates).values({
      storeId,
      holderName: 'LOJA FICTICIA LTDA',
      cnpj,
      serialNumber: '01',
      fingerprintSha256: 'AA',
      validFrom: new Date(Date.now() - 400 * 86_400_000),
      validTo: new Date(Date.now() + (certificate === 'valid' ? 1 : -1) * 30 * 86_400_000),
      // Conteúdo irrelevante aqui: o emissor falso não abre o certificado.
      pfxEncrypted: Buffer.from('teste'),
      passwordEncrypted: Buffer.from('teste'),
    });
  }

  const rowsOf = (saleId: string) =>
    admin.select().from(invoiceIssuances).where(eq(invoiceIssuances.saleId, saleId));

  it('during the free trial no invoice is issued (403)', async () => {
    const { auth, saleId } = await storeWithSale();
    const { svc, issuer } = service();
    await expect(svc.request(auth, saleId)).rejects.toMatchObject({
      status: 403,
      message:
        'A emissão de nota exige assinatura ativa. No teste grátis, estoque e vendas funcionam, mas a nota não.',
    });
    expect(issuer.calls).toBe(0);
  });

  it('needs complete fiscal data (422) and validated fiscal rules (422)', async () => {
    const { auth, saleId, storeId } = await storeWithSale();
    await admin
      .update(subscriptions)
      .set({ manualGrant: true })
      .where(eq(subscriptions.storeId, storeId));
    await expect(service().svc.request(auth, saleId)).rejects.toMatchObject({ status: 422 });

    await readyToIssue(storeId);
    const pending = service(new FakeFiscalIssuer(), new PendingFiscalRules());
    await expect(pending.svc.request(auth, saleId)).rejects.toMatchObject({
      status: 422,
      message: RULES_PENDING_MESSAGE,
    });
    expect(pending.issuer.calls).toBe(0);
    expect(await rowsOf(saleId)).toEqual([]);
  });

  it('an expired certificate blocks issuance even if fiscal_status says complete (422)', async () => {
    const { auth, saleId, storeId } = await storeWithSale();
    await readyToIssue(storeId, 'expired');
    const { svc, issuer } = service();
    await expect(svc.request(auth, saleId)).rejects.toMatchObject({
      status: 422,
      message: expect.stringContaining('certificado digital') as unknown,
    });
    expect(issuer.calls).toBe(0);
    expect(await rowsOf(saleId)).toEqual([]);
  });

  it('uses Focus NFe (homologation only) when its token is set, the fake issuer otherwise', () => {
    expect(fiscalIssuerFromEnv({}).provider).toBe('fake');
    expect(fiscalIssuerFromEnv({ FOCUS_NFE_TOKEN_HOMOLOGACAO: 'token-ficticio' }).provider).toBe(
      'focus_nfe',
    );
  });

  it('needs the buyer address on the invoice (422), without calling the provider', async () => {
    const { auth, saleId, storeId } = await storeWithSale({ buyerWithoutAddress: true });
    await readyToIssue(storeId);
    const { svc, issuer } = service();
    await expect(svc.request(auth, saleId)).rejects.toMatchObject({
      status: 422,
      message: expect.stringContaining('endereço do comprador') as unknown,
    });
    expect(issuer.calls).toBe(0);
  });

  it('passes the buyer address and kind to the issuer and the rules', async () => {
    const { auth, saleId, storeId } = await storeWithSale();
    await readyToIssue(storeId);
    const seen: unknown[] = [];
    const rules: FiscalRules = {
      codesFor: (context) => {
        seen.push(context.buyer);
        return testRules.codesFor(context);
      },
    };
    const issuer = new FakeFiscalIssuer();
    const drafts: unknown[] = [];
    const spy = issuer.issue.bind(issuer);
    issuer.issue = (input) => {
      drafts.push(input.invoice.recipient);
      return spy(input);
    };
    await new InvoiceIssuanceService(app, issuer, rules, new AccessService(app)).request(
      auth,
      saleId,
    );
    expect(seen).toEqual([{ kind: 'person', hasStateRegistration: false }]);
    expect(drafts[0]).toMatchObject({
      kind: 'person',
      stateRegistration: null,
      address: {
        street: 'Rua Fictícia',
        number: '100',
        district: 'Centro',
        city: 'Parelhas',
        uf: 'RN',
      },
    });
  });

  it('only a confirmed sale can be invoiced (409)', async () => {
    const { auth, saleId, storeId } = await storeWithSale({ confirm: false });
    await readyToIssue(storeId);
    await expect(service().svc.request(auth, saleId)).rejects.toMatchObject({ status: 409 });
  });

  it('authorizes once; asking again returns the same invoice without calling the provider', async () => {
    const { auth, saleId, storeId } = await storeWithSale();
    await readyToIssue(storeId);
    const { svc, issuer } = service();

    const first = await svc.request(auth, saleId);
    expect(first).toMatchObject({ status: 'authorized', sefazCode: '100' });
    expect(first.accessKey).toHaveLength(44);
    expect(first.reference).toMatch(/^nm-/);

    const again = await svc.request(auth, saleId);
    expect(again.id).toBe(first.id);
    expect(issuer.calls).toBe(1);
    expect(await svc.latest(auth, saleId)).toMatchObject({ id: first.id, status: 'authorized' });
  });

  it('simultaneous requests for the same sale create a single invoice', async () => {
    const { auth, saleId, storeId } = await storeWithSale();
    await readyToIssue(storeId);
    const { svc, issuer } = service();
    const results = await Promise.all([1, 2, 3].map(() => svc.request(auth, saleId)));
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect(await rowsOf(saleId)).toHaveLength(1);
    expect(issuer.calls).toBe(1);
  });

  it('a network failure keeps the request; retrying reuses the same reference', async () => {
    const { auth, saleId, storeId } = await storeWithSale();
    await readyToIssue(storeId);
    const { svc, issuer } = service(new FakeFiscalIssuer('network_error'));

    const failed = await svc.request(auth, saleId);
    expect(failed.status).toBe('requested');

    issuer.willRespond('authorized');
    const retried = await svc.request(auth, saleId);
    expect(retried).toMatchObject({
      id: failed.id,
      reference: failed.reference,
      status: 'authorized',
    });
    expect(issuer.calls).toBe(1);
  });

  it('after a rejection, a new request gets a new reference', async () => {
    const { auth, saleId, storeId } = await storeWithSale();
    await readyToIssue(storeId);
    const { svc, issuer } = service(new FakeFiscalIssuer('rejected'));

    const rejected = await svc.request(auth, saleId);
    expect(rejected).toMatchObject({ status: 'rejected', sefazMessage: 'Rejeição simulada' });

    issuer.willRespond('authorized');
    const ok = await svc.request(auth, saleId);
    expect(ok.status).toBe('authorized');
    expect(ok.reference).not.toBe(rejected.reference);
    expect(await rowsOf(saleId)).toHaveLength(2);
  });

  it('a repeated webhook does not change the result', async () => {
    const { auth, saleId, storeId } = await storeWithSale();
    await readyToIssue(storeId);
    const { svc, issuer } = service(new FakeFiscalIssuer('processing'));

    const pending = await svc.request(auth, saleId);
    expect(pending.status).toBe('processing');

    const authorized = issuer.finish(pending.reference, 'authorized');
    const first = await svc.applyWebhook(authorized);
    const second = await svc.applyWebhook(authorized);
    expect(first).toMatchObject({ status: 'authorized', accessKey: authorized.accessKey });
    expect(second).toEqual(first);

    // Um aviso atrasado de rejeição não desfaz a nota autorizada.
    const late = await svc.applyWebhook({ ...authorized, status: 'rejected', accessKey: null });
    expect(late?.status).toBe('authorized');

    // Aviso de referência desconhecida é ignorado.
    expect(await svc.applyWebhook({ ...authorized, reference: 'nm-desconhecida' })).toBeNull();
  });

  describe('isolation between stores', () => {
    it('store B cannot invoice nor see the invoice of a store A sale', async () => {
      const a = await storeWithSale();
      await readyToIssue(a.storeId);
      const { svc } = service();
      await svc.request(a.auth, a.saleId);

      const b = await storeWithSale();
      await readyToIssue(b.storeId);
      await expect(svc.request(b.auth, a.saleId)).rejects.toMatchObject({ status: 404 });
      expect(await svc.latest(b.auth, a.saleId)).toBeNull();
      const visible = await withTenant(app, { storeId: b.storeId }, (tx) =>
        tx.select().from(invoiceIssuances).where(eq(invoiceIssuances.saleId, a.saleId)),
      );
      expect(visible).toEqual([]);
    });
  });
});
