import { z } from 'zod';
import type { Money } from './money.js';
import { isValidNfeKey, normalizeNfeKey } from './nfe-key.js';
import {
  isoDateSchema,
  optionalTextSchema,
  positiveMoneySchema,
  uuidSchema,
  type StockStatus,
} from './stock.js';

export const SALE_STATUSES = ['draft', 'confirmed', 'cancelled'] as const;
export type SaleStatus = (typeof SALE_STATUSES)[number];

export const SALE_STATUS_LABELS: Record<SaleStatus, string> = {
  draft: 'Rascunho',
  confirmed: 'Confirmada',
  cancelled: 'Cancelada',
};

export const PAYMENT_METHODS = [
  'pix',
  'cash',
  'financing',
  'card',
  'transfer',
  'trade_in',
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  pix: 'Pix',
  cash: 'Dinheiro',
  financing: 'Financiamento',
  card: 'Cartão',
  transfer: 'Transferência',
  trade_in: 'Veículo na troca',
};

/** Formas aceitas no rascunho por enquanto; a troca entra na sessão seguinte. */
export const SIMPLE_PAYMENT_METHODS = ['pix', 'cash', 'financing', 'card', 'transfer'] as const;

export const salePaymentInputSchema = z.object({
  method: z.enum(SIMPLE_PAYMENT_METHODS, { error: 'Escolha a forma de pagamento' }),
  amount: positiveMoneySchema('Informe o valor'),
  notes: optionalTextSchema(200),
});

const saleFields = {
  buyerPartyId: uuidSchema('Escolha o comprador'),
  /** Quem vendeu; vazio = o usuário logado. */
  salespersonUserId: z
    .union([z.literal(''), uuidSchema('Vendedor inválido')])
    .nullish()
    .transform((v) => (v ? v : null)),
  soldOn: isoDateSchema('Data da venda inválida'),
  price: positiveMoneySchema('Informe o preço de venda'),
  payments: z.array(salePaymentInputSchema).max(20, { error: 'Máximo de 20 pagamentos' }),
  notes: optionalTextSchema(2000),
};

/** Rascunho de venda de uma entrada de estoque. */
export const saleCreateInputSchema = z.object({
  stockEntryId: uuidSchema('Escolha o veículo'),
  ...saleFields,
});

/** Edição do rascunho (o veículo não muda: descarte e crie outra venda). */
export const saleUpdateInputSchema = z.object(saleFields);

export const saleCancelInputSchema = z.object({
  reason: z
    .string({ error: 'Informe o motivo do cancelamento' })
    .trim()
    .min(3, { error: 'Informe o motivo do cancelamento' })
    .max(500, { error: 'Máximo de 500 caracteres' }),
});

/** Chave da nota emitida fora do sistema (até o marco 2). */
export const saleInvoiceInputSchema = z.object({
  externalInvoiceKey: z
    .string()
    .transform(normalizeNfeKey)
    .refine((v) => v === '' || isValidNfeKey(v), { error: 'Chave da nota inválida (44 números)' })
    .transform((v) => (v === '' ? null : v))
    .nullish()
    .transform((v) => v ?? null),
});

export type SaleCreateFormValues = z.input<typeof saleCreateInputSchema>;
export type SaleCreateInput = z.infer<typeof saleCreateInputSchema>;
export type SaleUpdateInput = z.infer<typeof saleUpdateInputSchema>;
export type SaleCancelInput = z.infer<typeof saleCancelInputSchema>;
export type SaleInvoiceInput = z.infer<typeof saleInvoiceInputSchema>;

export interface SalePaymentResponse {
  id: string;
  method: PaymentMethod;
  amount: Money;
  notes: string | null;
}

export interface SaleResponse {
  id: string;
  status: SaleStatus;
  stockEntry: {
    id: string;
    status: StockStatus;
    totalCost: Money;
    reservedParty: { id: string; name: string } | null;
  };
  vehicle: {
    id: string;
    brand: string;
    model: string;
    version: string | null;
    plate: string | null;
    manufactureYear: number;
    modelYear: number;
  };
  buyer: { id: string; name: string };
  salesperson: { id: string; name: string };
  soldOn: string;
  price: Money;
  payments: SalePaymentResponse[];
  paymentsTotal: Money;
  externalInvoiceKey: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SaleListResponse {
  items: SaleResponse[];
  total: number;
  page: number;
  pageSize: number;
}

export const SALE_FILTERS = ['open', 'draft', 'confirmed', 'cancelled', 'all'] as const;
export type SaleFilter = (typeof SALE_FILTERS)[number];

export const SALES_PAGE_SIZE = 20;
