import type { InvitePreviewResponse, TeamResponse } from '@notamotors/shared';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeMe, mockApi, renderApp } from '../../test/render-app';

afterEach(() => {
  vi.unstubAllGlobals();
});

const ME = { 'GET /auth/me': { status: 200, body: fakeMe() } };
const SELLER_ME = { 'GET /auth/me': { status: 200, body: { ...fakeMe(), role: 'seller' } } };
const SELLER_ID = '01a21cdf-0000-7000-8000-000000000061';
const INVITE_ID = '01a21cdf-0000-7000-8000-000000000071';

// Dados fictícios.
const team = (overrides: Partial<TeamResponse> = {}): TeamResponse => ({
  members: [
    {
      userId: 'u1',
      name: 'Maria Teste',
      email: 'maria@exemplo.test',
      role: 'owner',
      active: true,
      joinedAt: '2026-11-20T00:00:00.000Z',
    },
    {
      userId: SELLER_ID,
      name: 'João Vendedor',
      email: 'joao@exemplo.test',
      role: 'seller',
      active: true,
      joinedAt: '2026-11-25T00:00:00.000Z',
    },
  ],
  invites: [
    {
      id: INVITE_ID,
      email: 'pendente@exemplo.test',
      role: 'seller',
      expiresAt: '2026-12-07T00:00:00.000Z',
      createdAt: '2026-11-30T00:00:00.000Z',
    },
  ],
  ...overrides,
});

function fill(label: string, value: string) {
  const el = screen.getByLabelText(label);
  fireEvent.input(el, { target: { value } });
  fireEvent.change(el, { target: { value } });
}

describe('team page (owner)', () => {
  it('lists people and pending invites, and is linked from the menu', async () => {
    mockApi({
      ...ME,
      'GET /team': { status: 200, body: team() },
      'GET /stock?status=open&q=&page=1': {
        status: 200,
        body: { items: [], total: 0, page: 1, pageSize: 20 },
      },
    });
    renderApp('/app/estoque');
    fireEvent.click(await screen.findByRole('link', { name: 'Equipe' }));
    expect(await screen.findByText('Maria Teste (você)')).toBeTruthy();
    expect(screen.getByText('joao@exemplo.test · desde 25/11/2026')).toBeTruthy();
    expect(screen.getByText('pendente@exemplo.test')).toBeTruthy();
    expect(screen.getByText('Vendedor · vale até 07/12/2026')).toBeTruthy();
  });

  it('creates an invite and shows the link once', async () => {
    const calls = mockApi({
      ...ME,
      'GET /team': { status: 200, body: team({ invites: [] }) },
      'POST /team/invites': {
        status: 201,
        body: {
          invite: {
            id: INVITE_ID,
            email: 'novo@exemplo.test',
            role: 'seller',
            expiresAt: '2026-12-07T00:00:00.000Z',
            createdAt: '2026-11-30T00:00:00.000Z',
          },
          token: 'token-ficticio-123',
        },
      },
    });
    renderApp('/app/equipe');
    await screen.findByText('Maria Teste (você)');
    fill('E-mail do vendedor', ' Novo@Exemplo.test ');
    fireEvent.click(screen.getByRole('button', { name: 'Criar convite' }));

    const link = (await screen.findByLabelText('Link do convite')) as HTMLInputElement;
    expect(link.value).toBe(`${window.location.origin}/convite/token-ficticio-123`);
    expect(calls.find((c) => c.key === 'POST /team/invites')?.body).toEqual({
      email: 'novo@exemplo.test',
    });
  });

  it('shows the server message when the e-mail already has an account', async () => {
    const message =
      'Este e-mail já tem conta no NotaMotors. Por enquanto cada pessoa usa uma loja só.';
    mockApi({
      ...ME,
      'GET /team': { status: 200, body: team() },
      'POST /team/invites': { status: 409, body: { message } },
    });
    renderApp('/app/equipe');
    await screen.findByText('Maria Teste (você)');
    fill('E-mail do vendedor', 'existe@exemplo.test');
    fireEvent.click(screen.getByRole('button', { name: 'Criar convite' }));
    expect(await screen.findByText(message)).toBeTruthy();
  });

  it('cancels an invite and removes a seller after confirming', async () => {
    const calls = mockApi({
      ...ME,
      'GET /team': { status: 200, body: team() },
      [`DELETE /team/invites/${INVITE_ID}`]: { status: 204 },
      [`POST /team/members/${SELLER_ID}/deactivate`]: { status: 204 },
    });
    renderApp('/app/equipe');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Cancelar convite de pendente@exemplo.test' }),
    );
    await waitFor(() =>
      expect(calls.some((c) => c.key === `DELETE /team/invites/${INVITE_ID}`)).toBe(true),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remover João Vendedor' }));
    expect(calls.some((c) => c.key.includes('deactivate'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar remoção' }));
    await waitFor(() =>
      expect(calls.some((c) => c.key === `POST /team/members/${SELLER_ID}/deactivate`)).toBe(true),
    );
    // Não há botão para remover a si mesmo.
    expect(screen.queryByRole('button', { name: 'Remover Maria Teste' })).toBeNull();
  });
});

describe('team page (seller)', () => {
  it('shows only the people, without invite or remove actions', async () => {
    mockApi({
      ...SELLER_ME,
      'GET /team': {
        status: 200,
        body: {
          members: team().members.map((m) => ({ ...m, email: null })),
          invites: [],
        },
      },
    });
    renderApp('/app/equipe');
    expect(await screen.findByText('João Vendedor')).toBeTruthy();
    expect(screen.queryByLabelText('E-mail do vendedor')).toBeNull();
    expect(screen.queryByRole('button', { name: /Remover/ })).toBeNull();
    expect(screen.queryByText('Convites pendentes')).toBeNull();
  });
});

describe('invite link page', () => {
  const preview = (status: InvitePreviewResponse['status']): InvitePreviewResponse => ({
    storeName: 'Auto Teste',
    email: 'novo@exemplo.test',
    role: 'seller',
    status,
  });

  it('creates the account and enters the app', async () => {
    let loggedIn = false;
    const calls = mockApi({
      'GET /auth/me': () => (loggedIn ? { status: 200, body: fakeMe() } : { status: 401 }),
      'GET /invites/tok': { status: 200, body: preview('pending') },
      'POST /invites/tok/accept': () => {
        loggedIn = true;
        return { status: 201, body: { userId: 'u2', storeId: 's1' } };
      },
    });
    const router = renderApp('/convite/tok');
    expect(
      await screen.findByRole('heading', { name: 'Entrar na equipe de Auto Teste' }),
    ).toBeTruthy();
    expect(screen.getByText('novo@exemplo.test')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Criar conta e entrar' }));
    expect(await screen.findByText('Informe seu nome')).toBeTruthy();

    fill('Seu nome', 'Novo Vendedor');
    fill('Senha', 'senha-forte-123');
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta e entrar' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/app'));
    expect(calls.find((c) => c.key === 'POST /invites/tok/accept')?.body).toEqual({
      name: 'Novo Vendedor',
      password: 'senha-forte-123',
    });
  });

  it('a used invite points to the login', async () => {
    mockApi({
      'GET /auth/me': { status: 401 },
      'GET /invites/usado': { status: 200, body: preview('accepted') },
    });
    renderApp('/convite/usado');
    expect(await screen.findByText(/Este convite já foi usado/)).toBeTruthy();
  });

  it('an expired invite asks for a new one', async () => {
    mockApi({
      'GET /auth/me': { status: 401 },
      'GET /invites/vencido': { status: 200, body: preview('expired') },
    });
    renderApp('/convite/vencido');
    expect(await screen.findByText('Este convite venceu. Peça um novo à loja.')).toBeTruthy();
  });

  it('an unknown invite says so', async () => {
    mockApi({
      'GET /auth/me': { status: 401 },
      'GET /invites/nada': { status: 404, body: { message: 'Convite não encontrado' } },
    });
    renderApp('/convite/nada');
    expect(await screen.findByRole('heading', { name: 'Convite não encontrado' })).toBeTruthy();
  });

  it('someone already logged in is asked to log out first', async () => {
    mockApi({
      ...ME,
      'GET /invites/tok': { status: 200, body: preview('pending') },
      'POST /auth/logout': { status: 204 },
    });
    renderApp('/convite/tok');
    expect(await screen.findByText(/Você está conectado como maria@exemplo.test/)).toBeTruthy();
    expect(screen.queryByLabelText('Senha')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
    expect(await screen.findByLabelText('Senha')).toBeTruthy();
  });
});
