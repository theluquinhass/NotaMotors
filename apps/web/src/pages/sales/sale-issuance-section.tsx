import { zodResolver } from '@hookform/resolvers/zod';
import {
  ISSUANCE_STATUS_LABELS,
  issuanceCancelInputSchema,
  isIssuanceOpen,
  type IssuanceCancelInput,
  type SaleIssuanceResponse,
} from '@notamotors/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../api/client';
import { Field } from '../../components/field';
import { applyServerErrors } from '../../components/form-errors';
import { formatDateTime, formatNfeKey } from '../../format';

type IssuanceBody = { issuance: SaleIssuanceResponse | null };

export const issuanceKey = (saleId: string) => ['sales', saleId, 'issuance'] as const;

/** Último pedido de nota da venda; a página e a seção leem o mesmo cache. */
export function useSaleIssuance(saleId: string, enabled = true) {
  return useQuery({
    queryKey: issuanceKey(saleId),
    queryFn: () => api<IssuanceBody>(`/sales/${saleId}/issuance`),
    enabled,
  });
}

/** Nota com efeito (em andamento ou autorizada): não cabe chave de nota de fora. */
export const hasActiveIssuance = (issuance: SaleIssuanceResponse | null | undefined) =>
  !!issuance && (isIssuanceOpen(issuance.status) || issuance.status === 'authorized');

/**
 * Emissão da NF-e pelo NotaMotors (só o dono emite; todos veem a situação).
 * Pedir de novo usa a mesma referência: atualiza a situação, nunca cria outra nota.
 */
export function SaleIssuanceSection({
  saleId,
  isOwner,
  hasExternalKey,
}: {
  saleId: string;
  isOwner: boolean;
  hasExternalKey: boolean;
}) {
  const queryClient = useQueryClient();
  const query = useSaleIssuance(saleId);
  const issue = useMutation({
    mutationFn: () => api<IssuanceBody>(`/sales/${saleId}/issuance`, { method: 'POST', body: {} }),
    onSuccess: (data) => queryClient.setQueryData(issuanceKey(saleId), data),
  });

  if (query.isPending) return <p role="status">Carregando a nota…</p>;
  if (query.isError) return <p className="form-error">Não foi possível carregar a nota.</p>;

  const issuance = query.data.issuance;
  const open = issuance ? isIssuanceOpen(issuance.status) : false;
  const retryable = !issuance || issuance.status === 'failed' || issuance.status === 'rejected';
  const canIssue = isOwner && !hasExternalKey && (open || retryable);
  const errorMessage =
    issue.error instanceof ApiError
      ? issue.error.message
      : issue.error
        ? 'Algo deu errado. Tente de novo.'
        : null;

  return (
    <div className="stack">
      {issuance ? (
        <dl className="details">
          <div>
            <dt>Situação</dt>
            <dd>{ISSUANCE_STATUS_LABELS[issuance.status]}</dd>
          </div>
          {issuance.status === 'authorized' && issuance.accessKey ? (
            <>
              <div>
                <dt>Número e série</dt>
                <dd>
                  {issuance.number ?? '—'} / {issuance.series ?? '—'}
                </dd>
              </div>
              <div>
                <dt>Chave de acesso</dt>
                <dd>{formatNfeKey(issuance.accessKey)}</dd>
              </div>
            </>
          ) : null}
          <div>
            <dt>Pedido em</dt>
            <dd>{formatDateTime(issuance.requestedAt)}</dd>
          </div>
          {issuance.status === 'cancelled' && issuance.cancelledAt ? (
            <>
              <div>
                <dt>Cancelada em</dt>
                <dd>{formatDateTime(issuance.cancelledAt)}</dd>
              </div>
              <div>
                <dt>Motivo</dt>
                <dd>{issuance.cancelReason}</dd>
              </div>
            </>
          ) : null}
        </dl>
      ) : null}

      {issuance?.status === 'authorized' && issuance.cancelSefazMessage ? (
        <p className="form-error" role="alert">
          Cancelamento recusado:{' '}
          {[issuance.cancelSefazCode, issuance.cancelSefazMessage].filter(Boolean).join(' · ')}
        </p>
      ) : null}

      {issuance && (issuance.status === 'rejected' || issuance.status === 'failed') ? (
        <p className="form-error" role="alert">
          {[issuance.sefazCode, issuance.sefazMessage].filter(Boolean).join(' · ') ||
            'A nota não foi emitida.'}
        </p>
      ) : null}

      {errorMessage ? (
        <p className="form-error" role="alert">
          {errorMessage}
        </p>
      ) : null}

      {canIssue ? (
        <div className="section-actions">
          <button
            type="button"
            className={open ? 'button' : 'button primary inline'}
            disabled={issue.isPending}
            onClick={() => issue.mutate()}
          >
            {issue.isPending
              ? 'Enviando…'
              : open
                ? 'Atualizar situação'
                : issuance
                  ? 'Tentar emitir de novo'
                  : 'Emitir nota'}
          </button>
        </div>
      ) : null}

      {isOwner && issuance?.status === 'authorized' ? <CancelIssuance saleId={saleId} /> : null}
    </div>
  );
}

/** Cancelamento da nota autorizada, com justificativa. O prazo é decidido pela SEFAZ. */
function CancelIssuance({ saleId }: { saleId: string }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<IssuanceCancelInput>({
    resolver: zodResolver(issuanceCancelInputSchema),
    defaultValues: { reason: '' },
  });

  const submit = handleSubmit(async (input) => {
    try {
      const data = await api<IssuanceBody>(`/sales/${saleId}/issuance/cancel`, {
        method: 'POST',
        body: input,
      });
      queryClient.setQueryData(issuanceKey(saleId), data);
      setOpen(false);
    } catch (error) {
      applyServerErrors(error, setError);
    }
  });

  if (!open) {
    return (
      <div className="section-actions">
        <button type="button" className="button danger" onClick={() => setOpen(true)}>
          Cancelar nota
        </button>
      </div>
    );
  }
  return (
    <form onSubmit={submit} noValidate aria-label="Cancelar nota fiscal">
      <fieldset disabled={isSubmitting}>
        <Field
          label="Justificativa do cancelamento"
          hint="De 15 a 255 caracteres. Vai para a SEFAZ, que decide se ainda está no prazo."
          registration={register('reason')}
          error={errors.reason}
        />
        {errors.root ? (
          <p className="form-error" role="alert">
            {errors.root.message}
          </p>
        ) : null}
        <div className="section-actions">
          <button type="submit" className="button danger">
            {isSubmitting ? 'Cancelando…' : 'Confirmar cancelamento da nota'}
          </button>
          <button type="button" className="button" onClick={() => setOpen(false)}>
            Voltar
          </button>
        </div>
      </fieldset>
    </form>
  );
}
