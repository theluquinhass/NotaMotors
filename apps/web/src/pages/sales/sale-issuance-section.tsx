import {
  ISSUANCE_STATUS_LABELS,
  isIssuanceOpen,
  type SaleIssuanceResponse,
} from '@notamotors/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../api/client';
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
        </dl>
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
    </div>
  );
}
