import type { StoreFiscalResponse } from '@notamotors/shared';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakePfx, type FakeCertificateOptions } from '../../test/certificates.js';
import {
  Browser,
  fakeCnpj,
  invitedSeller,
  signedUpOwner,
  startApi,
  type TestApi,
} from '../../test/http.js';
import { lazyCertificateSecretBox } from '../crypto/secret-box.js';
import { createDatabase, type Database } from '../db/client.js';
import { storeCertificates, stores } from '../db/schema/index.js';
import { withTenant } from '../db/tenant.js';
import { certificateSecretContext } from './store-certificate.service.js';

interface ErrorBody {
  message: string;
  fields?: Record<string, string[]>;
}

const DAY = 86_400_000;
const PASSWORD = 'senha-do-certificado';

describe('store digital certificate (A1)', () => {
  let api: TestApi;
  let admin: Database;
  let app: Database;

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

  /** Dono com CNPJ, IE, UF e regime já cadastrados: só falta o certificado. */
  async function ownerWithFiscalData() {
    const owner = await signedUpOwner(api.baseUrl);
    const cnpj = await fakeCnpj();
    const res = await owner.browser.request('PUT', '/stores/current/fiscal', {
      cnpj,
      stateRegistration: '200000000',
      uf: 'RN',
      regime: 'simples',
      regimeValidFrom: '2026-01-01',
    });
    expect(res.status).toBe(200);
    return { ...owner, cnpj };
  }

  const upload = (browser: Browser, options: FakeCertificateOptions, password = PASSWORD) =>
    browser.request('PUT', '/stores/current/certificate', {
      fileBase64: fakePfx({ password: PASSWORD, ...options }).toString('base64'),
      password,
    });

  const activeRows = (storeId: string) =>
    admin
      .select()
      .from(storeCertificates)
      .where(eq(storeCertificates.storeId, storeId))
      .orderBy(asc(storeCertificates.createdAt));

  it('owner uploads a valid A1: checklist and fiscal status become complete', async () => {
    const { browser, cnpj, storeId } = await ownerWithFiscalData();
    const validTo = new Date(Date.now() + 200 * DAY);

    const res = await upload(browser, { cnpj, validTo });
    expect(res.status).toBe(200);
    const fiscal = (await res.json()) as StoreFiscalResponse;
    expect(fiscal.checklist.certificate).toBe(true);
    expect(fiscal.fiscalStatus).toBe('complete');
    expect(fiscal.certificate).toMatchObject({
      holderName: 'LOJA FICTICIA LTDA',
      cnpj,
      matchesStoreCnpj: true,
      validTo: new Date(Math.floor(validTo.getTime() / 1000) * 1000).toISOString(),
    });
    expect(fiscal.certificate!.daysToExpire).toBeGreaterThanOrEqual(198);
    // O arquivo e a senha nunca voltam para o navegador.
    const text = JSON.stringify(fiscal);
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toMatch(/pfx|passwordEncrypted/i);

    const [store] = await admin.select().from(stores).where(eq(stores.id, storeId));
    expect(store!.fiscalStatus).toBe('complete');
    expect((await browser.get('/stores/current/fiscal')).status).toBe(200);
  });

  it('stores the file and the password encrypted, readable only with the key and the right store', async () => {
    const { browser, cnpj, storeId } = await ownerWithFiscalData();
    const pfx = fakePfx({ cnpj, password: PASSWORD });
    await browser.request('PUT', '/stores/current/certificate', {
      fileBase64: pfx.toString('base64'),
      password: PASSWORD,
    });

    const [row] = await activeRows(storeId);
    expect(row!.pfxEncrypted!.includes(pfx.subarray(0, 64))).toBe(false);
    expect(row!.passwordEncrypted!.toString('utf8')).not.toContain(PASSWORD);

    const box = lazyCertificateSecretBox();
    expect(box.open(row!.pfxEncrypted!, certificateSecretContext(storeId, 'pfx'))).toEqual(pfx);
    expect(
      box
        .open(row!.passwordEncrypted!, certificateSecretContext(storeId, 'password'))
        .toString('utf8'),
    ).toBe(PASSWORD);
    // Copiado para outra loja (ou trocado de campo), o segredo não abre.
    expect(() =>
      box.open(row!.pfxEncrypted!, certificateSecretContext(crypto.randomUUID(), 'pfx')),
    ).toThrow();
    expect(() =>
      box.open(row!.passwordEncrypted!, certificateSecretContext(storeId, 'pfx')),
    ).toThrow();
  });

  it('wrong password: 400 on the password field, nothing saved', async () => {
    const { browser, cnpj, storeId } = await ownerWithFiscalData();
    const res = await upload(browser, { cnpj }, 'senha-errada');
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).fields?.password).toEqual([
      'Senha do certificado incorreta',
    ]);
    expect(await activeRows(storeId)).toEqual([]);
  });

  it('a file that is not a certificate: 400 on the file field', async () => {
    const { browser } = await ownerWithFiscalData();
    const res = await browser.request('PUT', '/stores/current/certificate', {
      fileBase64: Buffer.from('não é um certificado').toString('base64'),
      password: PASSWORD,
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).fields?.fileBase64?.[0]).toContain('.pfx');
  });

  it('rejects an expired certificate and one not valid yet (422)', async () => {
    const { browser, cnpj, storeId } = await ownerWithFiscalData();
    const expired = await upload(browser, {
      cnpj,
      validFrom: new Date('2024-01-10T12:00:00Z'),
      validTo: new Date('2025-01-10T12:00:00Z'),
    });
    expect(expired.status).toBe(422);
    expect(((await expired.json()) as ErrorBody).fields?.fileBase64).toEqual([
      'Certificado vencido em 10/01/2025',
    ]);

    const future = await upload(browser, {
      cnpj,
      validFrom: new Date(Date.now() + 10 * DAY),
      validTo: new Date(Date.now() + 400 * DAY),
    });
    expect(future.status).toBe(422);
    expect(await activeRows(storeId)).toEqual([]);
  });

  it('rejects a certificate of another CNPJ or without CNPJ (e-CPF)', async () => {
    const { browser } = await ownerWithFiscalData();
    const other = await upload(browser, { cnpj: '12ABC34501DE35' });
    expect(other.status).toBe(422);
    expect(((await other.json()) as ErrorBody).fields?.fileBase64?.[0]).toContain(
      '12.ABC.345/01DE-35',
    );

    const noCnpj = await upload(browser, { cnpj: null });
    expect(noCnpj.status).toBe(422);
    expect(((await noCnpj.json()) as ErrorBody).message).toContain('e-CNPJ');
  });

  it('asks for the company CNPJ before the certificate', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    const res = await upload(browser, { cnpj: await fakeCnpj() });
    expect(res.status).toBe(422);
    expect(((await res.json()) as ErrorBody).message).toBe(
      'Informe o CNPJ da empresa antes de enviar o certificado digital',
    );
  });

  it('a new upload replaces the active one and wipes the old file and password', async () => {
    const { browser, cnpj, storeId } = await ownerWithFiscalData();
    expect((await upload(browser, { cnpj })).status).toBe(200);
    expect((await upload(browser, { cnpj })).status).toBe(200);

    const rows = await activeRows(storeId);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ pfxEncrypted: null, passwordEncrypted: null });
    expect(rows[0]!.deactivatedAt).not.toBeNull();
    expect(rows[1]!.deactivatedAt).toBeNull();
    expect(rows[1]!.pfxEncrypted).not.toBeNull();
  });

  it('owner removes the certificate: fiscal status goes back to incomplete', async () => {
    const { browser, cnpj, storeId } = await ownerWithFiscalData();
    await upload(browser, { cnpj });

    const res = await browser.request('DELETE', '/stores/current/certificate');
    expect(res.status).toBe(200);
    const fiscal = (await res.json()) as StoreFiscalResponse;
    expect(fiscal).toMatchObject({ certificate: null, fiscalStatus: 'incomplete' });
    expect(fiscal.checklist.certificate).toBe(false);

    const [row] = await activeRows(storeId);
    expect(row).toMatchObject({ pfxEncrypted: null, passwordEncrypted: null });
    const [store] = await admin.select().from(stores).where(eq(stores.id, storeId));
    expect(store!.fiscalStatus).toBe('incomplete');

    expect((await browser.request('DELETE', '/stores/current/certificate')).status).toBe(404);
  });

  it('changing the company CNPJ afterwards unmarks the certificate', async () => {
    const { browser, cnpj } = await ownerWithFiscalData();
    await upload(browser, { cnpj });
    const res = await browser.request('PUT', '/stores/current/fiscal', {
      cnpj: await fakeCnpj(),
      stateRegistration: '200000000',
      uf: 'RN',
      regime: 'simples',
      regimeValidFrom: '2026-01-01',
    });
    const fiscal = (await res.json()) as StoreFiscalResponse;
    expect(fiscal.certificate?.matchesStoreCnpj).toBe(false);
    expect(fiscal.checklist.certificate).toBe(false);
    expect(fiscal.fiscalStatus).toBe('incomplete');
  });

  it('a seller sees the summary but cannot upload or remove (403)', async () => {
    const owner = await ownerWithFiscalData();
    await upload(owner.browser, { cnpj: owner.cnpj });
    const seller = await invitedSeller(api.baseUrl, owner.browser);

    const read = (await (
      await seller.browser.get('/stores/current/fiscal')
    ).json()) as StoreFiscalResponse;
    expect(read.certificate?.cnpj).toBe(owner.cnpj);

    const put = await upload(seller.browser, { cnpj: owner.cnpj });
    expect(put.status).toBe(403);
    expect(((await put.json()) as ErrorBody).message).toBe(
      'Só o dono da loja pode enviar o certificado digital',
    );
    const del = await seller.browser.request('DELETE', '/stores/current/certificate');
    expect(del.status).toBe(403);
  });

  it('requires login', async () => {
    const res = await upload(new Browser(api.baseUrl), { cnpj: await fakeCnpj() });
    expect(res.status).toBe(401);
  });

  it('store A never sees nor writes store B certificates (RLS)', async () => {
    const a = await ownerWithFiscalData();
    const b = await ownerWithFiscalData();
    await upload(b.browser, { cnpj: b.cnpj });

    await withTenant(app, { storeId: a.storeId, userId: a.userId }, async (tx) => {
      expect(await tx.select().from(storeCertificates)).toEqual([]);
      const wiped = await tx
        .update(storeCertificates)
        .set({ holderName: 'Invadido' })
        .where(eq(storeCertificates.storeId, b.storeId))
        .returning();
      expect(wiped).toEqual([]);
    });
    await expect(
      withTenant(app, { storeId: a.storeId }, (tx) =>
        tx.insert(storeCertificates).values({
          storeId: b.storeId,
          holderName: 'X',
          cnpj: b.cnpj,
          serialNumber: '01',
          fingerprintSha256: 'AA',
          validFrom: new Date(Date.now() - DAY),
          validTo: new Date(Date.now() + DAY),
          pfxEncrypted: Buffer.from('x'),
          passwordEncrypted: Buffer.from('x'),
        }),
      ),
    ).rejects.toMatchObject({ cause: { code: '42501' } });
    await withTenant(app, {}, async (tx) => {
      expect(await tx.select().from(storeCertificates)).toEqual([]);
    });
  });
});
