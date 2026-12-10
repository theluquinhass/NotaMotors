import { z } from 'zod';

/**
 * Dados que o RENAVE pede e que a loja recebe na compra do usado (Res. Contran 1.026/2026):
 * CRV e código de segurança (art. 18, II, usados na venda), assinatura do vendedor
 * (art. 15, VIII) e identificação prévia ou vistoria de entrada (art. 15, II). Ver docs/renave.md.
 */

/** Como o vendedor assinou a transferência: assinatura eletrônica ou firma reconhecida. */
export const SELLER_SIGNATURE_KINDS = ['electronic', 'notarized'] as const;
export type SellerSignatureKind = (typeof SELLER_SIGNATURE_KINDS)[number];

export const SELLER_SIGNATURE_KIND_LABELS: Record<SellerSignatureKind, string> = {
  electronic: 'Assinatura eletrônica',
  notarized: 'Firma reconhecida em cartório',
};

/** Conferência na entrada: identificação prévia ou vistoria (a critério da loja). */
export const ENTRY_CHECK_KINDS = ['prior_identification', 'inspection'] as const;
export type EntryCheckKind = (typeof ENTRY_CHECK_KINDS)[number];

export const ENTRY_CHECK_KIND_LABELS: Record<EntryCheckKind, string> = {
  prior_identification: 'Identificação prévia',
  inspection: 'Vistoria',
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** "AAAA-MM-DD" ou "AAAA-MM-DDTHH:MM" que existe no calendário (hora local do Brasil). */
function isRealDateTime(v: string): boolean {
  const d = new Date(`${v.length === 10 ? `${v}T00:00` : v}:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
}

/**
 * Número só com dígitos; pontos, espaços e traços digitados são ignorados. O tamanho exato do
 * CRV e do código não tem fonte oficial conferida: só um teto, até ler o manual da integradora.
 */
const optionalDigits = (message: string) =>
  z
    .string({ error: message })
    .transform((v) => v.replace(/[\s.-]/g, ''))
    .refine((v) => /^\d{0,20}$/.test(v), { error: message })
    .transform((v) => (v === '' ? null : v))
    .nullish()
    .transform((v) => v ?? null);

const optionalEnum = <T extends readonly [string, ...string[]]>(values: T, message: string) =>
  z
    .union([z.literal(''), z.enum(values, { error: message })])
    .nullish()
    .transform((v) => (v ? v : null));

const optionalString = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v ? v : null));

/** Campos do RENAVE; reaproveitados no formulário que também tem a nota de entrada. */
export const renaveDocumentsShape = {
  crvNumber: optionalDigits('Número do CRV inválido (só números)'),
  crvSecurityCode: optionalDigits('Código de segurança inválido (só números)'),
  sellerSignatureKind: optionalEnum(SELLER_SIGNATURE_KINDS, 'Forma de assinatura inválida'),
  /** Firma reconhecida: "AAAA-MM-DD". Eletrônica: "AAAA-MM-DDTHH:MM", hora do Brasil. */
  sellerSignedAt: optionalString,
  entryCheckKind: optionalEnum(ENTRY_CHECK_KINDS, 'Tipo de conferência inválido'),
  entryCheckReference: z
    .string()
    .trim()
    .max(60, { error: 'Máximo de 60 caracteres' })
    .nullish()
    .transform((v) => (v ? v : null)),
  entryCheckOn: optionalString,
};

type RenaveDocumentsParsed = {
  [K in keyof typeof renaveDocumentsShape]: z.output<(typeof renaveDocumentsShape)[K]>;
};

/** Regras entre campos (assinatura com data no formato certo; vistoria com tipo). */
export function refineRenaveDocuments(v: RenaveDocumentsParsed, ctx: z.RefinementCtx): void {
  if (v.sellerSignatureKind && !v.sellerSignedAt) {
    ctx.addIssue({
      code: 'custom',
      path: ['sellerSignedAt'],
      message:
        v.sellerSignatureKind === 'electronic'
          ? 'Informe a data e a hora da assinatura'
          : 'Informe a data do reconhecimento de firma',
    });
  }
  if (v.sellerSignedAt) {
    if (!v.sellerSignatureKind) {
      ctx.addIssue({
        code: 'custom',
        path: ['sellerSignatureKind'],
        message: 'Escolha como o vendedor assinou',
      });
    } else {
      const pattern = v.sellerSignatureKind === 'electronic' ? ISO_DATE_TIME : ISO_DATE;
      if (!pattern.test(v.sellerSignedAt) || !isRealDateTime(v.sellerSignedAt)) {
        ctx.addIssue({
          code: 'custom',
          path: ['sellerSignedAt'],
          message:
            v.sellerSignatureKind === 'electronic' ? 'Data e hora inválidas' : 'Data inválida',
        });
      }
    }
  }
  if (v.entryCheckOn && (!ISO_DATE.test(v.entryCheckOn) || !isRealDateTime(v.entryCheckOn))) {
    ctx.addIssue({ code: 'custom', path: ['entryCheckOn'], message: 'Data inválida' });
  }
  if ((v.entryCheckReference || v.entryCheckOn) && !v.entryCheckKind) {
    ctx.addIssue({
      code: 'custom',
      path: ['entryCheckKind'],
      message: 'Escolha se foi identificação prévia ou vistoria',
    });
  }
}

export const renaveDocumentsInputSchema = z
  .object(renaveDocumentsShape)
  .superRefine(refineRenaveDocuments);

export type RenaveDocumentsFormValues = z.input<typeof renaveDocumentsInputSchema>;
export type RenaveDocumentsInput = z.infer<typeof renaveDocumentsInputSchema>;

export const EMPTY_RENAVE_DOCUMENTS: RenaveDocumentsInput = {
  crvNumber: null,
  crvSecurityCode: null,
  sellerSignatureKind: null,
  sellerSignedAt: null,
  entryCheckKind: null,
  entryCheckReference: null,
  entryCheckOn: null,
};

export interface RenaveDocumentsResponse {
  crvNumber: string | null;
  /** Libera a transferência do veículo: só o dono recebe; null para o vendedor. */
  crvSecurityCode: string | null;
  /** Se o código foi informado (o vendedor vê só isto). */
  hasCrvSecurityCode: boolean;
  sellerSignatureKind: SellerSignatureKind | null;
  /** Mesmo formato da entrada: data (firma) ou data e hora do Brasil (eletrônica). */
  sellerSignedAt: string | null;
  entryCheckKind: EntryCheckKind | null;
  entryCheckReference: string | null;
  entryCheckOn: string | null;
}

export type RenaveChecklistKey =
  'invoice' | 'sellerSignature' | 'entryCheck' | 'crvNumber' | 'crvSecurityCode';

export interface RenaveChecklistItem {
  key: RenaveChecklistKey;
  label: string;
  done: boolean;
}

/**
 * O que falta para registrar a compra (art. 15) e, depois, a venda (art. 18) no RENAVE.
 * Calculado na leitura, nunca gravado.
 */
export function renaveChecklist(
  acquisition: {
    invoiceKey: string | null;
    invoiceNumber: string | null;
    documents: RenaveDocumentsResponse;
  } | null,
): RenaveChecklistItem[] {
  const d = acquisition?.documents;
  return [
    {
      key: 'invoice',
      label: 'Nota de entrada (chave e número)',
      done: Boolean(acquisition?.invoiceKey && acquisition.invoiceNumber),
    },
    {
      key: 'sellerSignature',
      label: 'Assinatura do vendedor',
      done: Boolean(d?.sellerSignatureKind && d.sellerSignedAt),
    },
    {
      key: 'entryCheck',
      label: 'Identificação prévia ou vistoria',
      done: Boolean(d?.entryCheckKind),
    },
    { key: 'crvNumber', label: 'Número do CRV', done: Boolean(d?.crvNumber) },
    {
      key: 'crvSecurityCode',
      label: 'Código de segurança do CRV',
      done: Boolean(d?.hasCrvSecurityCode),
    },
  ];
}
