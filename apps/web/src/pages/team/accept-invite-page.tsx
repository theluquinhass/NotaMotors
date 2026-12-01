import { zodResolver } from '@hookform/resolvers/zod';
import {
  inviteAcceptInputSchema,
  ROLE_LABELS,
  type InviteAcceptInput,
  type InvitePreviewResponse,
  type InviteStatus,
} from '@notamotors/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { api, ApiError } from '../../api/client';
import { ME_KEY, useMe } from '../../auth/use-me';
import { AuthLayout } from '../../components/auth-layout';
import { Field } from '../../components/field';
import { applyServerErrors } from '../../components/form-errors';

const UNAVAILABLE: Record<Exclude<InviteStatus, 'pending'>, string> = {
  accepted: 'Este convite já foi usado. Se a conta é sua, entre pelo login.',
  revoked: 'Este convite foi cancelado pela loja.',
  expired: 'Este convite venceu. Peça um novo à loja.',
};

/** Página do link de convite: a pessoa cria a conta e entra na equipe da loja. */
export function AcceptInvitePage() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const me = useMe();
  // Sai e continua nesta página (o useLogout padrão leva para o login).
  const logout = useMutation({
    mutationFn: () => api<void>('/auth/logout', { method: 'POST' }),
    onSettled: () => queryClient.setQueryData(ME_KEY, null),
  });

  const invite = useQuery({
    queryKey: ['invite', token],
    queryFn: () => api<InvitePreviewResponse>(`/invites/${token}`),
    retry: false,
  });

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<InviteAcceptInput>({
    resolver: zodResolver(inviteAcceptInputSchema),
    defaultValues: { name: '', password: '' },
  });

  const onSubmit = handleSubmit(async (input) => {
    try {
      await api(`/invites/${token}/accept`, { method: 'POST', body: input });
      // O aceite já abre a sessão: busca a conta e entra no app.
      await queryClient.invalidateQueries({ queryKey: ME_KEY });
      await navigate('/app', { replace: true });
    } catch (error) {
      applyServerErrors(error, setError);
    }
  });

  if (invite.isPending || me.isPending) {
    return (
      <AuthLayout title="Convite">
        <p role="status">Carregando…</p>
      </AuthLayout>
    );
  }

  if (invite.error instanceof ApiError && invite.error.status === 404) {
    return (
      <AuthLayout title="Convite não encontrado">
        <p>Confira se o link foi copiado inteiro, ou peça um novo à loja.</p>
      </AuthLayout>
    );
  }

  const data = invite.data;
  if (!data) {
    return (
      <AuthLayout title="Convite">
        <p className="form-error">Não foi possível abrir o convite. Tente de novo.</p>
      </AuthLayout>
    );
  }

  if (data.status !== 'pending') {
    return (
      <AuthLayout title="Convite indisponível">
        <p>{UNAVAILABLE[data.status]}</p>
        <p>
          <Link to="/login">Ir para o login</Link>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={`Entrar na equipe de ${data.storeName}`}>
      <p className="lead">
        Convite para entrar como <strong>{ROLE_LABELS[data.role].toLowerCase()}</strong> com o
        e-mail <strong>{data.email}</strong>. Crie sua senha para entrar.
      </p>

      {me.data ? (
        <div className="notice">
          <p>
            Você está conectado como {me.data.user.email}. Para aceitar este convite, saia primeiro.
          </p>
          <button
            type="button"
            className="button"
            disabled={logout.isPending}
            onClick={() => logout.mutate()}
          >
            Sair
          </button>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate>
          <Field
            label="Seu nome"
            autoComplete="name"
            registration={register('name')}
            error={errors.name}
          />
          <Field
            label="Senha"
            type="password"
            autoComplete="new-password"
            hint="Pelo menos 8 caracteres"
            registration={register('password')}
            error={errors.password}
          />
          {errors.root ? (
            <p className="form-error" role="alert">
              {errors.root.message}
            </p>
          ) : null}
          <button type="submit" className="button primary" disabled={isSubmitting}>
            {isSubmitting ? 'Criando conta…' : 'Criar conta e entrar'}
          </button>
        </form>
      )}
    </AuthLayout>
  );
}
