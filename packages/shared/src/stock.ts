import { z } from 'zod';
import { isMoney, parseBrl, type Money } from './money.js';
import { isValidNfeKey, normalizeNfeKey } from './nfe-key.js';
import type { PartyResponse } from './parties.js';
import {
  EMPTY_RENAVE_DOCUMENTS,
  refineRenaveDocuments,
  renaveDocumentsInputSchema,
  renaveDocumentsShape,
  type RenaveDocumentsResponse,
} from './renave-documents.js';
import type { TaxRegime } from './store-fiscal.js';
import { vehicleInputSchema, type VehicleResponse } from './vehicles.js';

export const STOCK_STATUSES = ['available', 'reserved', 'sold'] as const;
export type StockStatus = (typeof STOCK_STATUSES)[number];

export const STOCK_STATUS_LABELS: Record<StockStatus, string> = {
  available: 'Disponível',
  reserved: 'Reservado',
  sold: 'Vendido',
};

export const ACQUISITION_KINDS = ['purchase', 'trade_in'] as const;
export type AcquisitionKind = (typeof ACQUISITION_KINDS)[number];

/** Tipo fiscal do vendedor, copiado na data da compra (base do crédito presumido a partir de 2027). */
export const SELLER_FISCAL_TYPES = ['person', 'mei', 'company_simples', 'company_regular'] as const;
export type SellerFiscalType = (typeof SELLER_FISCAL_TYPES)[number];

export const SELLER_FISCAL_TYPE_LABELS: Record<SellerFiscalType, string> = {
  person: 'Pessoa física',
  mei: 'MEI',
  company_simples: 'PJ do Simples Nacional',
  company_regular: 'PJ do regime regular',
};

/** Quem emitiu a nota de entrada: a própria loja (compra de PF) ou o vendedor (PJ). */
export const INVOICE_ISSUERS = ['store', 'seller'] as const;
export type InvoiceIssuer = (typeof INVOICE_ISSUERS)[number];

export const INVOICE_ISSUER_LABELS: Record<InvoiceIssuer, string> = {
  store: 'Emitida pela loja',
  seller: 'Emitida pelo vendedor',
};

/** Tipo fiscal do vendedor, ou o motivo pelo qual a pessoa ainda não pode vender à loja. */
export type SellerFiscalTypeResult =
  { ok: true; type: SellerFiscalType } | { ok: false; message: string };

export function sellerFiscalType(
  p: Pick<PartyResponse, 'kind' | 'document' | 'isMei'> & { companyTaxRegime: TaxRegime | null },
): SellerFiscalTypeResult {
  if (!p.document) {
    return { ok: false, message: 'Complete o CPF/CNPJ do vendedor antes de registrar a compra' };
  }
  if (p.kind === 'person') return { ok: true, type: 'person' };
  if (p.isMei) return { ok: true, type: 'mei' };
  if (p.companyTaxRegime === 'simples') return { ok: true, type: 'company_simples' };
  if (p.companyTaxRegime === 'regular') return { ok: true, type: 'company_regular' };
  return {
    ok: false,
    message: 'Informe o regime tributário do vendedor (PJ) antes de registrar a compra',
  };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Data "AAAA-MM-DD" que existe no calendário. */
export const isoDateSchema = (message: string) =>
  z
    .string({ error: message })
    .regex(ISO_DATE, { error: message })
    .refine(
      (v) => {
        const d = new Date(`${v}T00:00:00Z`);
        return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
      },
      { error: message },
    );

/**
 * Valor em reais. Aceita texto digitado ("45.000,50") ou centavos inteiros (o que o front envia
 * depois de validar); assim o mesmo schema serve ao formulário e à API.
 */
export const moneySchema = (message: string) =>
  z.union([z.string(), z.number()], { error: message }).transform((v, ctx) => {
    const cents = typeof v === 'number' ? v : parseBrl(v);
    if (cents === null || !isMoney(cents)) {
      ctx.addIssue({ code: 'custom', message });
      return z.NEVER;
    }
    return cents;
  });

const positiveMoney = (message: string) =>
  moneySchema(message).refine((v) => v > 0, { error: message });

/** Valor opcional: vazio vira null; preenchido precisa ser maior que zero. */
const optionalPositiveMoney = (message: string) =>
  z
    .union([z.string(), z.number()], { error: message })
    .transform((v, ctx) => {
      if (typeof v === 'string' && v.trim() === '') return null;
      const cents = typeof v === 'number' ? v : parseBrl(v);
      if (cents === null || !isMoney(cents) || cents <= 0) {
        ctx.addIssue({ code: 'custom', message });
        return z.NEVER;
      }
      return cents;
    })
    .nullish()
    .transform((v) => v ?? null);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: `Máximo de ${max} caracteres` })
    .transform((v) => (v === '' ? null : v))
    .nullish()
    .transform((v) => v ?? null);

const uuidSchema = (message: string) =>
  z
    .string({ error: message })
    .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, {
      error: message,
    });

/** Nota de entrada: opcional na compra, completada depois pelo dono. */
const invoiceFields = {
  invoiceKey: z
    .string()
    .transform(normalizeNfeKey)
    .refine((v) => v === '' || isValidNfeKey(v), { error: 'Chave da nota inválida (44 números)' })
    .transform((v) => (v === '' ? null : v))
    .nullish()
    .transform((v) => v ?? null),
  invoiceNumber: z
    .string()
    .trim()
    .regex(/^(\d{1,9})?$/, { error: 'Número da nota inválido' })
    .transform((v) => (v === '' ? null : v))
    .nullish()
    .transform((v) => v ?? null),
  invoiceSeries: z
    .string()
    .trim()
    .regex(/^(\d{1,3})?$/, { error: 'Série inválida' })
    .transform((v) => (v === '' ? null : v))
    .nullish()
    .transform((v) => v ?? null),
  invoiceIssuer: z
    .union([z.literal(''), z.enum(INVOICE_ISSUERS, { error: 'Emitente inválido' })])
    .nullish()
    .transform((v) => (v ? v : null)),
};

/**
 * Entrada no estoque por compra. O veículo é um já cadastrado (`vehicleId`) ou novo (`vehicle`),
 * nunca os dois.
 */
export const stockPurchaseInputSchema = z
  .object({
    vehicleId: uuidSchema('Veículo inválido')
      .nullish()
      .transform((v) => v ?? null),
    vehicle: vehicleInputSchema.nullish().transform((v) => v ?? null),
    sellerPartyId: uuidSchema('Escolha o vendedor'),
    acquiredOn: isoDateSchema('Data da compra inválida'),
    amount: positiveMoney('Informe o valor da compra'),
    entryDate: isoDateSchema('Data de entrada inválida'),
    entryKm: z.coerce
      .number<string | number>({ error: 'Quilometragem inválida' })
      .int({ error: 'Quilometragem inválida' })
      .min(0, { error: 'Quilometragem inválida' })
      .max(9_999_999, { error: 'Quilometragem inválida' }),
    askingPrice: optionalPositiveMoney('Preço anunciado inválido'),
    ...invoiceFields,
    notes: optionalText(2000),
    /** Dados do RENAVE (CRV, assinatura, vistoria): opcionais na entrada, completados depois. */
    documents: renaveDocumentsInputSchema.nullish().transform((v) => v ?? EMPTY_RENAVE_DOCUMENTS),
  })
  .superRefine((v, ctx) => {
    if (!v.vehicleId === !v.vehicle) {
      ctx.addIssue({
        code: 'custom',
        path: ['vehicleId'],
        message: 'Escolha um veículo cadastrado ou cadastre um novo',
      });
    }
    if (v.entryDate < v.acquiredOn) {
      ctx.addIssue({
        code: 'custom',
        path: ['entryDate'],
        message: 'A entrada não pode ser antes da compra',
      });
    }
  });

/**
 * Documentos da compra que o dono completa depois da entrada: nota de entrada e dados do
 * RENAVE (CRV, assinatura do vendedor, vistoria). Substitui todos de uma vez.
 */
export const stockDocumentsInputSchema = z
  .object({ ...invoiceFields, ...renaveDocumentsShape })
  .superRefine(refineRenaveDocuments);

export type StockDocumentsFormValues = z.input<typeof stockDocumentsInputSchema>;
export type StockDocumentsInput = z.infer<typeof stockDocumentsInputSchema>;

const optionalNote = optionalText(500);

/** Reservar um veículo disponível para uma pessoa, com prazo opcional. */
export const stockReserveInputSchema = z.object({
  partyId: uuidSchema('Escolha para quem é a reserva'),
  until: z
    .union([z.literal(''), isoDateSchema('Prazo inválido')])
    .nullish()
    .transform((v) => (v ? v : null)),
  note: optionalNote,
});

export type StockReserveFormValues = z.input<typeof stockReserveInputSchema>;
export type StockReserveInput = z.infer<typeof stockReserveInputSchema>;

/** Liberar a reserva (o veículo volta a ficar disponível). O corpo pode vir vazio. */
export const stockReleaseInputSchema = z
  .object({ note: optionalNote })
  .nullish()
  .transform((v) => v ?? { note: null });
export type StockReleaseInput = z.infer<typeof stockReleaseInputSchema>;

export type StockPurchaseFormValues = z.input<typeof stockPurchaseInputSchema>;
export type StockPurchaseInput = z.infer<typeof stockPurchaseInputSchema>;

export interface AcquisitionResponse {
  id: string;
  kind: AcquisitionKind;
  seller: { id: string; name: string };
  sellerFiscalType: SellerFiscalType;
  acquiredOn: string;
  /** Valor da compra; null para o vendedor (só o dono vê custos). */
  amount: Money | null;
  invoiceKey: string | null;
  invoiceNumber: string | null;
  invoiceSeries: string | null;
  invoiceIssuer: InvoiceIssuer | null;
  /** Nunca calculado sem regra validada por contador; sempre null no marco 1. */
  presumedCreditAmount: Money | null;
  presumedCreditValidated: boolean;
  notes: string | null;
  /** Dados do RENAVE; o código de segurança só vai para o dono. */
  documents: RenaveDocumentsResponse;
}

export interface StatusEventResponse {
  id: string;
  fromStatus: StockStatus | null;
  toStatus: StockStatus;
  occurredAt: string;
  note: string | null;
}

export const PREPARATION_COST_CATEGORIES = [
  'mechanical',
  'bodywork',
  'cleaning',
  'parts',
  'documentation',
  'other',
] as const;
export type PreparationCostCategory = (typeof PREPARATION_COST_CATEGORIES)[number];

export const PREPARATION_COST_CATEGORY_LABELS: Record<PreparationCostCategory, string> = {
  mechanical: 'Mecânica',
  bodywork: 'Funilaria e pintura',
  cleaning: 'Limpeza e estética',
  parts: 'Peças',
  documentation: 'Documentação e despachante',
  other: 'Outros',
};

/** Custo de preparação lançado numa entrada de estoque. */
export const preparationCostInputSchema = z.object({
  category: z.enum(PREPARATION_COST_CATEGORIES, { error: 'Escolha a categoria' }),
  description: z
    .string({ error: 'Descreva o custo' })
    .trim()
    .min(1, { error: 'Descreva o custo' })
    .max(160, { error: 'Máximo de 160 caracteres' }),
  amount: positiveMoney('Informe o valor'),
  incurredOn: isoDateSchema('Data inválida'),
  supplierPartyId: z
    .union([z.literal(''), uuidSchema('Fornecedor inválido')])
    .nullish()
    .transform((v) => (v ? v : null)),
  notes: optionalText(2000),
});

export type PreparationCostFormValues = z.input<typeof preparationCostInputSchema>;
export type PreparationCostInput = z.infer<typeof preparationCostInputSchema>;

export interface PreparationCostResponse {
  id: string;
  category: PreparationCostCategory;
  description: string;
  amount: Money;
  incurredOn: string;
  supplier: { id: string; name: string } | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StockEntryResponse {
  id: string;
  status: StockStatus;
  entryDate: string;
  entryKm: number;
  askingPrice: Money | null;
  reservedParty: { id: string; name: string } | null;
  reservedUntil: string | null;
  vehicle: VehicleResponse;
  acquisition: AcquisitionResponse | null;
  /** Soma dos custos de preparação (calculada na leitura, nunca gravada). null para o vendedor. */
  preparationTotal: Money | null;
  /** Valor da compra + custos de preparação. null para o vendedor. */
  totalCost: Money | null;
  createdAt: string;
  updatedAt: string;
}

export interface StockEntryDetailResponse extends StockEntryResponse {
  events: StatusEventResponse[];
  /** Vazio para o vendedor (só o dono vê custos). */
  costs: PreparationCostResponse[];
}

export interface StockListResponse {
  items: StockEntryResponse[];
  total: number;
  page: number;
  pageSize: number;
}

/** Filtro da lista: `open` (padrão) = disponível ou reservado. */
export const STOCK_FILTERS = ['open', 'available', 'reserved', 'sold', 'all'] as const;
export type StockFilter = (typeof STOCK_FILTERS)[number];

export const STOCK_PAGE_SIZE = 20;

// Reaproveitados pelos schemas de venda.
export { optionalText as optionalTextSchema, positiveMoney as positiveMoneySchema, uuidSchema };
