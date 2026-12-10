import { z } from 'zod';

/** Situação do pedido de NF-e de uma venda (enum `issuance_status` no banco). */
export type IssuanceStatus =
  'requested' | 'processing' | 'authorized' | 'rejected' | 'failed' | 'cancelled';

export const ISSUANCE_STATUS_LABELS: Record<IssuanceStatus, string> = {
  requested: 'Enviando',
  processing: 'Em processamento na SEFAZ',
  authorized: 'Autorizada',
  rejected: 'Rejeitada pela SEFAZ',
  failed: 'Não enviada',
  cancelled: 'Cancelada',
};

/** Pedido ainda sem resposta final: dá para pedir de novo para atualizar a situação. */
export const isIssuanceOpen = (status: IssuanceStatus) =>
  status === 'requested' || status === 'processing';

/** Último pedido de nota da venda (`GET`/`POST /api/sales/:id/issuance`). */
export interface SaleIssuanceResponse {
  id: string;
  saleId: string;
  reference: string;
  status: IssuanceStatus;
  /** Chave de acesso (44 dígitos), só quando autorizada. */
  accessKey: string | null;
  number: string | null;
  series: string | null;
  sefazCode: string | null;
  sefazMessage: string | null;
  /** ISO 8601 (UTC) */
  requestedAt: string;
  authorizedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  /** Resposta da SEFAZ ao último pedido de cancelamento (aceito ou recusado). */
  cancelSefazCode: string | null;
  cancelSefazMessage: string | null;
}

/** Justificativa do cancelamento da NF-e: 15 a 255 caracteres (campo xJust do evento). */
export const issuanceCancelInputSchema = z.object({
  reason: z
    .string({ error: 'Informe a justificativa do cancelamento' })
    .trim()
    .min(15, { error: 'A justificativa precisa ter pelo menos 15 caracteres' })
    .max(255, { error: 'A justificativa pode ter no máximo 255 caracteres' }),
});

export type IssuanceCancelInput = z.infer<typeof issuanceCancelInputSchema>;
