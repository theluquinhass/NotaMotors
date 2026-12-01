import { zodResolver } from '@hookform/resolvers/zod';
import {
  INVITE_TTL_DAYS,
  inviteCreateInputSchema,
  ROLE_LABELS,
  type InviteCreatedResponse,
  type InviteCreateInput,
  type MeResponse,
  type TeamResponse,
} from '@notamotors/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { api } from '../../api/client';
import { AppLayout } from '../../components/app-layout';
import { Field } from '../../components/field';
import { applyServerErrors } from '../../components/form-errors';
import { formatDate } from '../../format';

const TEAM_KEY = ['team'] as const;

/** Link que o dono manda para a pessoa (WhatsApp, e-mail): o token só aparece agora. */
function InviteLink({ email, token }: { email: string; token: string }) {
  const link = `${window.location.origin}/convite/${token}`;
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="form-success invite-link" role="status">
      <p>
        Convite criado para <strong>{email}</strong>. Envie este link para a pessoa (vale{' '}
        {INVITE_TTL_DAYS} dias e só aparece agora):
      </p>
      <div className="search">
        <label htmlFor="invite-link" className="sr-only">
          Link do convite
        </label>
        <input id="invite-link" readOnly value={link} onFocus={(e) => e.target.select()} />
        <button type="button" className="button" onClick={() => void copy()}>
          {copied ? 'Copiado' : 'Copiar link'}
        </button>
      </div>
    </div>
  );
}

function InviteForm({ onCreated }: { onCreated: (r: InviteCreatedResponse) => void }) {
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<InviteCreateInput>({
    resolver: zodResolver(inviteCreateInputSchema),
    defaultValues: { email: '' },
  });
  const submit = handleSubmit(async (input) => {
    try {
      onCreated(await api<InviteCreatedResponse>('/team/invites', { method: 'POST', body: input }));
      reset();
    } catch (error) {
      applyServerErrors(error, setError, { 409: 'email' });
    }
  });
  return (
    <form onSubmit={submit} noValidate aria-label="Convidar vendedor">
      <fieldset disabled={isSubmitting}>
        <Field
          label="E-mail do vendedor"
          type="email"
          registration={register('email')}
          error={errors.email}
        />
        {errors.root ? (
          <p className="form-error" role="alert">
            {errors.root.message}
          </p>
        ) : null}
        <div className="form-actions">
          <button type="submit" className="button primary inline">
            {isSubmitting ? 'Criando…' : 'Criar convite'}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

export function TeamPage({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const isOwner = me.role === 'owner';
  const [created, setCreated] = useState<InviteCreatedResponse | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const team = useQuery({ queryKey: TEAM_KEY, queryFn: () => api<TeamResponse>('/team') });
  const refresh = () => queryClient.invalidateQueries({ queryKey: TEAM_KEY });

  const run = async (fn: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await fn();
      await refresh();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Algo deu errado. Tente de novo.');
    }
  };

  return (
    <AppLayout me={me}>
      <h1>Equipe</h1>
      <p className="lead">
        {isOwner
          ? 'Convide vendedores por link. Eles veem o valor dos veículos, mas não os custos.'
          : 'Pessoas da equipe da loja.'}
      </p>

      {isOwner ? (
        <section className="card" aria-labelledby="invite-title">
          <h2 id="invite-title">Convidar vendedor</h2>
          <InviteForm
            onCreated={(r) => {
              setCreated(r);
              void refresh();
            }}
          />
          {created ? <InviteLink email={created.invite.email} token={created.token} /> : null}
        </section>
      ) : null}

      {team.isPending ? <p role="status">Carregando…</p> : null}
      {actionError ? (
        <p className="form-error" role="alert">
          {actionError}
        </p>
      ) : null}

      {team.data ? (
        <div className="stack">
          <section className="card" aria-labelledby="members-title">
            <h2 id="members-title">Pessoas</h2>
            <ul className="costs" aria-label="Pessoas da equipe">
              {team.data.members.map((m) => (
                <li key={m.userId}>
                  <div className="list-row">
                    <span className="list-title">
                      {m.name}
                      {m.userId === me.user.id ? ' (você)' : ''}
                    </span>
                    <span className={`badge ${m.active ? 'available' : 'sold'}`}>
                      {m.active ? ROLE_LABELS[m.role] : 'Removido'}
                    </span>
                  </div>
                  {m.email ? (
                    <span className="list-meta">
                      {m.email} · desde {formatDate(m.joinedAt.slice(0, 10))}
                    </span>
                  ) : null}
                  {isOwner && m.active && m.userId !== me.user.id ? (
                    <div className="row-actions">
                      {confirmRemove === m.userId ? (
                        <>
                          <button
                            type="button"
                            className="link-button danger"
                            onClick={() =>
                              void run(() =>
                                api(`/team/members/${m.userId}/deactivate`, { method: 'POST' }),
                              ).then(() => setConfirmRemove(null))
                            }
                          >
                            Confirmar remoção
                          </button>
                          <button
                            type="button"
                            className="link-button"
                            onClick={() => setConfirmRemove(null)}
                          >
                            Manter
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="link-button"
                          onClick={() => setConfirmRemove(m.userId)}
                          aria-label={`Remover ${m.name}`}
                        >
                          Remover da equipe
                        </button>
                      )}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>

          {isOwner ? (
            <section className="card" aria-labelledby="invites-title">
              <h2 id="invites-title">Convites pendentes</h2>
              {team.data.invites.length === 0 ? (
                <p className="list-meta">Nenhum convite pendente.</p>
              ) : (
                <ul className="costs" aria-label="Convites pendentes">
                  {team.data.invites.map((i) => (
                    <li key={i.id}>
                      <span className="list-title">{i.email}</span>
                      <span className="list-meta">
                        {ROLE_LABELS[i.role]} · vale até {formatDate(i.expiresAt.slice(0, 10))}
                      </span>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="link-button"
                          aria-label={`Cancelar convite de ${i.email}`}
                          onClick={() =>
                            void run(() => api(`/team/invites/${i.id}`, { method: 'DELETE' }))
                          }
                        >
                          Cancelar convite
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}
        </div>
      ) : null}
    </AppLayout>
  );
}
