import {
  FakeFiscalIssuer,
  PendingFiscalRules,
  RULES_PENDING_MESSAGE,
  type FiscalRules,
} from '@notamotors/fiscal';
import {
  nfeKeyCheckDigit,
  type PartyResponse,
  type SaleIssuanceResponse,
  type SaleResponse,
  type StockEntryDetailResponse,
} from '@notamotors/shared';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fakeChassis,
  fakeCnpj,
  fakeCpf,
  fakeRenavam,
  invitedSeller,
  signedUpOwner,
  startApi,
  type TestApi,
} from '../../test/http.js';
import { AccessService } from '../access/access.service.js';
import type { AuthContext } from '../auth/auth-context.js';
import { createDatabase, type Database } from '../db/client.js';
import {
  invoiceCorrections,
  invoiceIssuances,
  sales,
  storeCertificates,
  stores,
  subscriptions,
} from '../db/schema/index.js';
import { withTenant } from '../db/tenant.js';
import { InvoiceIssuanceService } from './invoice-issuance.service.js';
import { fiscalIssuerFromEnv } from './invoices.module.js';
import { FISCAL_ISSUER } from './tokens.js';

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

  it('a forged webhook cannot authorize: the stored status is the one the provider reports', async () => {
    const { auth, saleId, storeId } = await storeWithSale();
    await readyToIssue(storeId);
    const { svc, issuer } = service(new FakeFiscalIssuer('processing'));
    const pending = await svc.request(auth, saleId);

    const forged = await svc.applyWebhook({
      reference: pending.reference,
      status: 'authorized',
      accessKey: '9'.repeat(44),
      number: '1',
      series: '1',
      sefazCode: '100',
      sefazMessage: 'Forjado',
    });
    expect(forged).toMatchObject({ status: 'processing', accessKey: null });

    // Provedor fora do ar na consulta: erro para quem chamou, pedido continua em aberto.
    issuer.getStatus = () => Promise.reject(new Error('Falha de rede simulada'));
    await expect(svc.applyWebhook({ ...forged, reference: pending.reference })).rejects.toThrow();
    expect((await svc.latest(auth, saleId))?.status).toBe('processing');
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

  describe('Focus NFe webhook route', () => {
    const SECRET = 'segredo-de-teste-do-webhook';
    const post = (body: unknown, authorization?: string) =>
      fetch(`${api.baseUrl}/webhooks/focus-nfe`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(authorization === undefined ? {} : { authorization }),
        },
        body: JSON.stringify(body),
      });

    /** Pedido "em processamento" de uma venda real, conhecido pelo emissor falso da API. */
    async function processingIssuance() {
      const { saleId, storeId } = await storeWithSale();
      const reference = `nm-${crypto.randomUUID()}`;
      await admin.insert(invoiceIssuances).values({
        storeId,
        saleId,
        reference,
        provider: 'fake',
        environment: 'homologation',
        status: 'processing',
      });
      const issuer = api.app.get<FakeFiscalIssuer>(FISCAL_ISSUER);
      return { reference, issuer };
    }

    const rowOf = async (reference: string) =>
      (
        await admin.select().from(invoiceIssuances).where(eq(invoiceIssuances.reference, reference))
      )[0]!;

    it('rejects calls without the secret or with a wrong one (401), changing nothing', async () => {
      const { reference, issuer } = await processingIssuance();
      const authorized = issuer.finish(reference, 'authorized');
      expect((await post(authorized)).status).toBe(401);
      expect((await post(authorized, 'segredo-errado')).status).toBe(401);
      expect((await rowOf(reference)).status).toBe('processing');
    });

    it('with the secret, applies what the provider reports; a repeated notice changes nothing', async () => {
      const { reference, issuer } = await processingIssuance();
      const authorized = issuer.finish(reference, 'authorized');

      const res = await post(authorized, SECRET);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ received: true, applied: true });
      const row = await rowOf(reference);
      expect(row).toMatchObject({ status: 'authorized', accessKey: authorized.accessKey });

      expect((await post({ ...authorized, status: 'rejected' }, SECRET)).status).toBe(200);
      expect(await rowOf(reference)).toEqual(row);
    });

    it('a forged body cannot authorize a note the provider still has in processing', async () => {
      const { reference, issuer } = await processingIssuance();
      issuer.willRespond('processing');
      await issuer.issue({ reference, environment: 'homologation', invoice: {} as never });

      const forged = { reference, status: 'authorized', accessKey: '9'.repeat(44) };
      expect((await post(forged, SECRET)).status).toBe(200);
      expect((await rowOf(reference)).status).toBe('processing');
    });

    it('unknown reference or unreadable body: accepted and ignored (200)', async () => {
      const unknown = await post({ reference: 'nm-desconhecida', status: 'authorized' }, SECRET);
      expect(unknown.status).toBe(200);
      expect(await unknown.json()).toEqual({ received: true, applied: false });
      expect((await post({ qualquer: 'coisa' }, SECRET)).status).toBe(200);
    });

    it('provider down on the check: 202, the request stays open', async () => {
      const { reference, issuer } = await processingIssuance();
      const original = issuer.getStatus.bind(issuer);
      issuer.getStatus = () => Promise.reject(new Error('Falha de rede simulada'));
      try {
        const res = await post({ reference, status: 'authorized' }, SECRET);
        expect(res.status).toBe(202);
        expect(await res.json()).toEqual({ received: true, applied: false });
      } finally {
        issuer.getStatus = original;
      }
      expect((await rowOf(reference)).status).toBe('processing');
    });

    it('is off (503) when the secret is not configured', async () => {
      const saved = process.env.FOCUS_NFE_WEBHOOK_SECRET;
      delete process.env.FOCUS_NFE_WEBHOOK_SECRET;
      try {
        expect((await post({}, SECRET)).status).toBe(503);
      } finally {
        process.env.FOCUS_NFE_WEBHOOK_SECRET = saved;
      }
    });
  });

  describe('sale issuance routes', () => {
    const issuanceOf = async (res: Response) =>
      ((await res.json()) as { issuance: SaleIssuanceResponse | null }).issuance;

    /** Chave de NF-e válida e fictícia (dígito verificador certo). */
    const fakeNfeKey = () => {
      let base = '24';
      while (base.length < 43) base += Math.floor(Math.random() * 10);
      return base + nfeKeyCheckDigit(base);
    };

    const insertIssuance = (storeId: string, saleId: string, status: 'processing' | 'failed') =>
      admin.insert(invoiceIssuances).values({
        storeId,
        saleId,
        reference: `nm-${crypto.randomUUID()}`,
        provider: 'fake',
        environment: 'homologation',
        status,
      });

    it('GET shows the latest request (null before any), for owner and seller', async () => {
      const { browser, storeId, saleId } = await storeWithSale();
      const res = await browser.get(`/sales/${saleId}/issuance`);
      expect(res.status).toBe(200);
      expect(await issuanceOf(res)).toBeNull();

      await insertIssuance(storeId, saleId, 'processing');
      const seller = await invitedSeller(api.baseUrl, browser);
      const seen = await issuanceOf(await seller.browser.get(`/sales/${saleId}/issuance`));
      expect(seen).toMatchObject({ saleId, status: 'processing', accessKey: null });
    });

    it('POST is owner-only (403 for the seller)', async () => {
      const { browser, saleId } = await storeWithSale();
      const seller = await invitedSeller(api.baseUrl, browser);
      const res = await seller.browser.post(`/sales/${saleId}/issuance`);
      expect(res.status).toBe(403);
      expect(((await res.json()) as { message: string }).message).toBe(
        'Só o dono da loja pode emitir a nota fiscal',
      );
    });

    it('POST goes through every check: trial (403), then pending fiscal rules (422)', async () => {
      const { browser, storeId, saleId } = await storeWithSale();
      expect((await browser.post(`/sales/${saleId}/issuance`)).status).toBe(403);

      await readyToIssue(storeId);
      const res = await browser.post(`/sales/${saleId}/issuance`);
      expect(res.status).toBe(422);
      expect(((await res.json()) as { message: string }).message).toBe(RULES_PENDING_MESSAGE);
      expect(await issuanceOf(await browser.get(`/sales/${saleId}/issuance`))).toBeNull();
    });

    it('a sale with an external invoice key cannot be issued here (409)', async () => {
      const { auth, saleId, storeId } = await storeWithSale();
      await readyToIssue(storeId);
      await admin
        .update(sales)
        .set({ externalInvoiceKey: fakeNfeKey() })
        .where(eq(sales.id, saleId));
      const { svc, issuer } = service();
      await expect(svc.request(auth, saleId)).rejects.toMatchObject({ status: 409 });
      expect(issuer.calls).toBe(0);
    });

    it('with an active issuance: no external key and no cancel (409); after a failure, both allowed', async () => {
      const { browser, storeId, saleId } = await storeWithSale();
      await insertIssuance(storeId, saleId, 'processing');

      const key = await browser.request('PUT', `/sales/${saleId}/invoice`, {
        externalInvoiceKey: fakeNfeKey(),
      });
      expect(key.status).toBe(409);
      const cancel = await browser.post(`/sales/${saleId}/cancel`, { reason: 'Teste' });
      expect(cancel.status).toBe(409);
      expect(((await cancel.json()) as { message: string }).message).toContain('nota emitida');

      await admin
        .update(invoiceIssuances)
        .set({ status: 'failed' })
        .where(eq(invoiceIssuances.saleId, saleId));
      expect(
        (
          await browser.request('PUT', `/sales/${saleId}/invoice`, {
            externalInvoiceKey: fakeNfeKey(),
          })
        ).status,
      ).toBe(200);
    });

    it("store B sees nothing of store A's sale invoice", async () => {
      const a = await storeWithSale();
      await insertIssuance(a.storeId, a.saleId, 'processing');
      const b = await storeWithSale();
      expect(await issuanceOf(await b.browser.get(`/sales/${a.saleId}/issuance`))).toBeNull();
      expect((await b.browser.post(`/sales/${a.saleId}/issuance`)).status).toBe(403);
    });
  });

  describe('cancelling the invoice', () => {
    const REASON = 'Venda desfeita a pedido do comprador';

    /** Venda com nota autorizada pelo emissor falso, e o serviço que a emitiu. */
    async function authorizedSale() {
      const sale = await storeWithSale();
      await readyToIssue(sale.storeId);
      const { svc, issuer } = service();
      const issued = await svc.request(sale.auth, sale.saleId);
      expect(issued.status).toBe('authorized');
      return { ...sale, svc, issuer, issued };
    }

    it('cancels an authorized invoice: keeps key and number, records reason and SEFAZ answer', async () => {
      const { auth, saleId, svc, issuer, issued } = await authorizedSale();
      const cancelled = await svc.cancel(auth, saleId, REASON);
      expect(cancelled).toMatchObject({
        status: 'cancelled',
        accessKey: issued.accessKey,
        number: issued.number,
        cancelReason: REASON,
        cancelSefazCode: '135',
      });
      expect(cancelled.cancelledAt).not.toBeNull();
      expect(issuer.cancelCalls).toBe(1);

      // De novo: nada para cancelar.
      await expect(svc.cancel(auth, saleId, REASON)).rejects.toMatchObject({ status: 409 });
      // Depois de cancelar a nota, a venda pode ser emitida de novo (nova referência).
      const again = await svc.request(auth, saleId);
      expect(again.reference).not.toBe(issued.reference);
    });

    it('a SEFAZ refusal keeps the invoice authorized and records the answer', async () => {
      const { auth, saleId, svc, issuer } = await authorizedSale();
      issuer.willCancel('rejected');
      expect(await svc.cancel(auth, saleId, REASON)).toMatchObject({
        status: 'authorized',
        cancelledAt: null,
        cancelSefazCode: '999',
        cancelSefazMessage: 'Cancelamento recusado (simulado)',
      });
    });

    it('lost answer: checks the provider; cancelled there means cancelled here', async () => {
      const { auth, saleId, svc, issuer } = await authorizedSale();
      issuer.willCancel('network_error');
      expect(await svc.cancel(auth, saleId, REASON)).toMatchObject({ status: 'cancelled' });
    });

    it('provider down on both calls: 503 and the invoice stays authorized', async () => {
      const { auth, saleId, svc, issuer } = await authorizedSale();
      issuer.cancel = () => Promise.reject(new Error('Falha de rede simulada'));
      issuer.getStatus = () => Promise.reject(new Error('Falha de rede simulada'));
      await expect(svc.cancel(auth, saleId, REASON)).rejects.toMatchObject({ status: 503 });
      expect((await svc.latest(auth, saleId))?.status).toBe('authorized');
    });

    it('a webhook reporting a cancellation done elsewhere is recorded', async () => {
      const { auth, saleId, svc, issuer, issued } = await authorizedSale();
      await issuer.cancel({
        reference: issued.reference,
        environment: 'homologation',
        reason: REASON,
      });
      const view = await svc.applyWebhook({ ...issued, status: 'cancelled' });
      expect(view).toMatchObject({
        status: 'cancelled',
        cancelReason: 'Cancelada fora do NotaMotors',
      });
      expect((await svc.latest(auth, saleId))?.status).toBe('cancelled');
    });

    it('route: owner only, justification of 15+ characters, 409 without an authorized invoice', async () => {
      const { browser, saleId } = await storeWithSale();
      const seller = await invitedSeller(api.baseUrl, browser);
      const bySeller = await seller.browser.post(`/sales/${saleId}/issuance/cancel`, {
        reason: REASON,
      });
      expect(bySeller.status).toBe(403);

      const short = await browser.post(`/sales/${saleId}/issuance/cancel`, { reason: 'curta' });
      expect(short.status).toBe(400);

      const none = await browser.post(`/sales/${saleId}/issuance/cancel`, { reason: REASON });
      expect(none.status).toBe(409);
    });

    it('after the invoice is cancelled, the sale itself can be cancelled', async () => {
      const { auth, browser, saleId, svc } = await authorizedSale();
      const blocked = await browser.post(`/sales/${saleId}/cancel`, { reason: 'Teste' });
      expect(blocked.status).toBe(409);
      await svc.cancel(auth, saleId, REASON);
      expect((await browser.post(`/sales/${saleId}/cancel`, { reason: 'Teste' })).status).toBe(200);
    });
  });

  describe('correction letters (CC-e)', () => {
    const TEXT = 'Correção do complemento do endereço do destinatário';

    async function authorizedSale() {
      const sale = await storeWithSale();
      await readyToIssue(sale.storeId);
      const { svc, issuer } = service();
      const issued = await svc.request(sale.auth, sale.saleId);
      expect(issued.status).toBe('authorized');
      return { ...sale, svc, issuer, issued };
    }

    it('sends letters, numbered by the provider, and lists them oldest first', async () => {
      const { auth, saleId, svc } = await authorizedSale();
      const first = await svc.correct(auth, saleId, TEXT);
      const second = await svc.correct(auth, saleId, `${TEXT} (segunda)`);
      expect(first).toMatchObject({
        status: 'authorized',
        sequence: 1,
        sefazCode: '135',
        text: TEXT,
      });
      expect(second.sequence).toBe(2);
      expect((await svc.corrections(auth, saleId)).map((c) => c.sequence)).toEqual([1, 2]);
    });

    it('a SEFAZ refusal is recorded without a number', async () => {
      const { auth, saleId, svc, issuer } = await authorizedSale();
      issuer.willCorrect('rejected');
      expect(await svc.correct(auth, saleId, TEXT)).toMatchObject({
        status: 'rejected',
        sequence: null,
        sefazMessage: 'Carta de correção recusada (simulado)',
      });
    });

    it('only for an authorized note: 409 without one and after cancelling', async () => {
      const plain = await storeWithSale();
      await expect(service().svc.correct(plain.auth, plain.saleId, TEXT)).rejects.toMatchObject({
        status: 409,
      });

      const { auth, saleId, svc } = await authorizedSale();
      await svc.correct(auth, saleId, TEXT);
      await svc.cancel(auth, saleId, 'Venda desfeita a pedido do comprador');
      await expect(svc.correct(auth, saleId, TEXT)).rejects.toMatchObject({ status: 409 });
      // As cartas da nota cancelada continuam visíveis.
      expect(await svc.corrections(auth, saleId)).toHaveLength(1);
    });

    it('at most 20 authorized letters per note', async () => {
      const { auth, saleId, svc, issued, storeId } = await authorizedSale();
      const [row] = await admin
        .select({ id: invoiceIssuances.id })
        .from(invoiceIssuances)
        .where(eq(invoiceIssuances.reference, issued.reference));
      await admin.insert(invoiceCorrections).values(
        Array.from({ length: 20 }, (_, i) => ({
          storeId,
          issuanceId: row!.id,
          text: TEXT,
          status: 'authorized' as const,
          sequence: i + 1,
        })),
      );
      await expect(svc.correct(auth, saleId, TEXT)).rejects.toMatchObject({ status: 409 });
    });

    it('provider down: 503, nothing recorded', async () => {
      const { auth, saleId, svc, issuer } = await authorizedSale();
      issuer.willCorrect('network_error');
      await expect(svc.correct(auth, saleId, TEXT)).rejects.toMatchObject({ status: 503 });
      expect(await svc.corrections(auth, saleId)).toEqual([]);
    });

    it('routes: seller can list but not send (403); short text is a 400; list starts empty', async () => {
      const { browser, saleId } = await storeWithSale();
      const list = await browser.get(`/sales/${saleId}/issuance/corrections`);
      expect(list.status).toBe(200);
      expect(await list.json()).toEqual({ corrections: [] });

      expect(
        (await browser.post(`/sales/${saleId}/issuance/corrections`, { text: 'curta' })).status,
      ).toBe(400);

      const seller = await invitedSeller(api.baseUrl, browser);
      expect((await seller.browser.get(`/sales/${saleId}/issuance/corrections`)).status).toBe(200);
      const send = await seller.browser.post(`/sales/${saleId}/issuance/corrections`, {
        text: TEXT,
      });
      expect(send.status).toBe(403);
    });
  });
});
