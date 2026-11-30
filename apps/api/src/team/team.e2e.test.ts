import type {
  InviteCreatedResponse,
  InvitePreviewResponse,
  MeResponse,
  TeamResponse,
} from '@notamotors/shared';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  Browser,
  fakeChassis,
  fakeCpf,
  fakeSignup,
  signedUpOwner,
  startApi,
  type TestApi,
} from '../../test/http.js';
import { createDatabase, type Database } from '../db/client.js';
import { storeInvites } from '../db/schema/index.js';
import { withTenant } from '../db/tenant.js';

interface ErrorBody {
  message: string;
  fields?: Record<string, string[]>;
}

describe('team and invites', () => {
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

  // Dados fictícios.
  const newEmail = () => `vendedor-${crypto.randomUUID()}@exemplo.test`;

  async function invite(browser: Browser, email = newEmail()) {
    const res = await browser.post('/team/invites', { email });
    return { res, json: (await res.json()) as InviteCreatedResponse & ErrorBody, email };
  }

  async function accept(token: string, body: Record<string, unknown> = {}) {
    const browser = new Browser(api.baseUrl);
    const res = await browser.post(`/invites/${token}/accept`, {
      name: 'Vendedor Convidado',
      password: 'senha-forte-123',
      ...body,
    });
    return { res, browser, json: (await res.json()) as ErrorBody };
  }

  const preview = async (token: string) => {
    const res = await fetch(`${api.baseUrl}/invites/${token}`);
    return { res, json: (await res.json()) as InvitePreviewResponse & ErrorBody };
  };

  /** Dono + vendedor que entrou pelo convite. */
  async function ownerWithSeller() {
    const owner = await signedUpOwner(api.baseUrl);
    const { json, email } = await invite(owner.browser);
    const { browser: seller } = await accept(json.token);
    const me = (await (await seller.get('/auth/me')).json()) as MeResponse;
    return { owner, seller, sellerId: me.user.id, sellerEmail: email };
  }

  it('the owner invites by e-mail and gets a one-time token for the link', async () => {
    const { browser } = await signedUpOwner(api.baseUrl);
    const { res, json } = await invite(browser, ' Novo.Vendedor@Exemplo.TEST ');
    expect(res.status).toBe(201);
    expect(json.invite).toMatchObject({ email: 'novo.vendedor@exemplo.test', role: 'seller' });
    expect(json.token.length).toBeGreaterThan(30);

    // O banco guarda só o hash.
    const [row] = await admin
      .select()
      .from(storeInvites)
      .where(eq(storeInvites.id, json.invite.id));
    expect(row!.tokenHash).not.toBe(json.token);

    const team = (await (await browser.get('/team')).json()) as TeamResponse;
    expect(team.invites.map((i) => i.email)).toEqual(['novo.vendedor@exemplo.test']);
    expect(team.members).toHaveLength(1);
  });

  it('the link shows store, e-mail and status; an unknown token is 404', async () => {
    const owner = await signedUpOwner(api.baseUrl);
    const { json, email } = await invite(owner.browser);
    const { res, json: p } = await preview(json.token);
    expect(res.status).toBe(200);
    expect(p).toEqual({ storeName: expect.any(String), email, role: 'seller', status: 'pending' });
    expect((await preview('token-que-nao-existe')).res.status).toBe(404);
  });

  it('accepting creates the account as seller, logs in and uses the invite once', async () => {
    const owner = await signedUpOwner(api.baseUrl);
    const { json, email } = await invite(owner.browser);
    const { res, browser } = await accept(json.token);
    expect(res.status).toBe(201);

    const me = (await (await browser.get('/auth/me')).json()) as MeResponse;
    expect(me).toMatchObject({
      user: { name: 'Vendedor Convidado', email },
      store: { id: owner.storeId },
      role: 'seller',
    });
    expect((await preview(json.token)).json.status).toBe('accepted');

    const again = await accept(json.token, { name: 'Outra Pessoa' });
    expect(again.res.status).toBe(409);
    expect(again.json.message).toBe('Este convite já foi usado');

    // Entra de novo pelo login normal.
    const login = await new Browser(api.baseUrl).post('/auth/login', {
      email,
      password: 'senha-forte-123',
    });
    expect(login.status).toBe(200);
  });

  it('two clicks at the same time on the link create only one account', async () => {
    const owner = await signedUpOwner(api.baseUrl);
    const { json } = await invite(owner.browser);
    const results = await Promise.all([accept(json.token), accept(json.token)]);
    expect(results.map((r) => r.res.status).sort()).toEqual([201, 409]);
    const team = (await (await owner.browser.get('/team')).json()) as TeamResponse;
    expect(team.members).toHaveLength(2);
  });

  it('refuses an e-mail that already has an account (one store per person for now)', async () => {
    const owner = await signedUpOwner(api.baseUrl);
    const other = fakeSignup();
    await new Browser(api.baseUrl).post('/auth/signup', other);
    const { res, json } = await invite(owner.browser, other.email);
    expect(res.status).toBe(409);
    expect(json.message).toBe(
      'Este e-mail já tem conta no NotaMotors. Por enquanto cada pessoa usa uma loja só.',
    );
  });

  it('one pending invite per e-mail; a revoked invite cannot be used', async () => {
    const owner = await signedUpOwner(api.baseUrl);
    const first = await invite(owner.browser);
    const dup = await invite(owner.browser, first.email);
    expect(dup.res.status).toBe(409);
    expect(dup.json.message).toBe('Já existe um convite pendente para este e-mail');

    const del = await owner.browser.request('DELETE', `/team/invites/${first.json.invite.id}`);
    expect(del.status).toBe(204);
    const used = await accept(first.json.token);
    expect(used.res.status).toBe(409);
    expect(used.json.message).toBe('Este convite foi cancelado pela loja');

    expect((await invite(owner.browser, first.email)).res.status).toBe(201);
  });

  it('an expired invite cannot be used, and does not block a new one', async () => {
    const owner = await signedUpOwner(api.baseUrl);
    const { json, email } = await invite(owner.browser);
    await admin
      .update(storeInvites)
      .set({ expiresAt: sql`now() - interval '1 minute'` })
      .where(eq(storeInvites.id, json.invite.id));

    expect((await preview(json.token)).json.status).toBe('expired');
    const res = await accept(json.token);
    expect(res.res.status).toBe(409);
    expect(res.json.message).toBe('Este convite venceu. Peça um novo à loja');

    const team = (await (await owner.browser.get('/team')).json()) as TeamResponse;
    expect(team.invites).toEqual([]);
    expect((await invite(owner.browser, email)).res.status).toBe(201);
  });

  it('a seller sees only names, and cannot invite, revoke or remove', async () => {
    const { owner, seller } = await ownerWithSeller();
    const team = (await (await seller.get('/team')).json()) as TeamResponse;
    expect(team.invites).toEqual([]);
    expect(team.members.map((m) => [m.role, m.email])).toEqual([
      ['owner', null],
      ['seller', null],
    ]);

    const denied = await seller.post('/team/invites', { email: newEmail() });
    expect(denied.status).toBe(403);
    expect(((await denied.json()) as ErrorBody).message).toBe(
      'Só o dono da loja pode convidar pessoas para a equipe',
    );
    expect((await seller.post(`/team/members/${owner.userId}/deactivate`)).status).toBe(403);
  });

  it('removing a seller ends their sessions and blocks login; the owner cannot remove themselves', async () => {
    const { owner, seller, sellerId, sellerEmail } = await ownerWithSeller();
    expect((await seller.get('/auth/me')).status).toBe(200);

    expect((await owner.browser.post(`/team/members/${owner.userId}/deactivate`)).status).toBe(409);
    expect((await owner.browser.post(`/team/members/${sellerId}/deactivate`)).status).toBe(204);

    expect((await seller.get('/auth/me')).status).toBe(401);
    const login = await new Browser(api.baseUrl).post('/auth/login', {
      email: sellerEmail,
      password: 'senha-forte-123',
    });
    expect(login.status).toBe(401);
    expect(((await login.json()) as ErrorBody).message).toBe('Seu acesso a esta loja foi removido');

    const team = (await (await owner.browser.get('/team')).json()) as TeamResponse;
    expect(team.members.find((m) => m.userId === sellerId)?.active).toBe(false);
    expect((await owner.browser.post(`/team/members/${sellerId}/deactivate`)).status).toBe(404);
  });

  it('a removed seller cannot be named as salesperson of a new sale', async () => {
    const { owner, sellerId } = await ownerWithSeller();
    await owner.browser.post(`/team/members/${sellerId}/deactivate`);

    const party = (await (
      await owner.browser.post('/parties', {
        kind: 'person',
        document: await fakeCpf(),
        name: 'Pessoa Fictícia',
      })
    ).json()) as { id: string };
    const entry = (await (
      await owner.browser.post('/stock/purchases', {
        sellerPartyId: party.id,
        vehicle: {
          category: 'car',
          chassis: fakeChassis(),
          brand: 'Fiat',
          model: 'Uno',
          manufactureYear: 2015,
          modelYear: 2015,
        },
        acquiredOn: '2026-11-20',
        entryDate: '2026-11-20',
        entryKm: 0,
        amount: 1_000_000,
      })
    ).json()) as { id: string };
    const res = await owner.browser.post('/sales', {
      stockEntryId: entry.id,
      buyerPartyId: party.id,
      salespersonUserId: sellerId,
      soldOn: '2026-11-29',
      price: 1_200_000,
      payments: [],
    });
    expect(res.status).toBe(422);
    expect(((await res.json()) as ErrorBody).fields?.salespersonUserId).toEqual([
      'Vendedor não encontrado nesta loja',
    ]);
  });

  describe('isolation between stores', () => {
    it('store B cannot see, revoke or remove anything of store A', async () => {
      const a = await ownerWithSeller();
      const pending = await invite(a.owner.browser);
      const b = await signedUpOwner(api.baseUrl);

      const teamB = (await (await b.browser.get('/team')).json()) as TeamResponse;
      expect(teamB.members).toHaveLength(1);
      expect(teamB.invites).toEqual([]);
      expect(
        (await b.browser.request('DELETE', `/team/invites/${pending.json.invite.id}`)).status,
      ).toBe(404);
      expect((await b.browser.post(`/team/members/${a.sellerId}/deactivate`)).status).toBe(404);
      expect((await a.seller.get('/auth/me')).status).toBe(200);
    });

    it('without the token, the API role sees no invite at all (RLS)', async () => {
      const owner = await signedUpOwner(api.baseUrl);
      await invite(owner.browser);
      const rows = await withTenant(app, {}, (tx) => tx.select().from(storeInvites));
      expect(rows).toEqual([]);
      const { rows: viaFn } = await app.execute(sql`select * from app_invite_by_token('x')`);
      expect(viaFn).toEqual([]);
    });
  });
});
