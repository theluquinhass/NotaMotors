/**
 * Emissor fiscal ("EmissorFiscal" no CLAUDE.md): a API fiscal (Focus NFe recomendada,
 * ver docs/api-fiscal.md) fica atrás desta interface. Trocar de provedor não muda o resto.
 */

/** Durante o desenvolvimento, só homologação (regra do CLAUDE.md). */
export type FiscalEnvironment = 'homologation' | 'production';

export type FiscalProvider = 'fake' | 'focus_nfe';

/**
 * Situação devolvida pelo provedor. `processing`: a SEFAZ ainda não respondeu.
 * `cancelled`: nota autorizada e depois cancelada (só aparece na consulta).
 */
export type IssuerStatus = 'processing' | 'authorized' | 'rejected' | 'failed' | 'cancelled';

export interface IssuanceResult {
  /** A nossa referência, enviada ao provedor (uma por pedido de nota). */
  reference: string;
  status: IssuerStatus;
  accessKey: string | null;
  number: string | null;
  series: string | null;
  sefazCode: string | null;
  sefazMessage: string | null;
}

/**
 * Códigos fiscais da operação. Vêm de regras com vigência validadas por contador
 * (FiscalRules); nunca têm valor padrão no código. Cada um diz a tag do leiaute da NF-e.
 */
export interface FiscalCodes {
  /** natOp */
  operationNature: string;
  /** CFOP */
  cfop: string;
  /** NCM */
  ncm: string;
  /** orig (origem da mercadoria) */
  icmsOrigin: string;
  /** CST ou CSOSN do ICMS */
  icmsSituation: string;
  /** CST do PIS */
  pisSituation: string;
  /** CST da COFINS */
  cofinsSituation: string;
  /** CST do IBS/CBS */
  ibsCbsSituation: string;
  /** cClassTrib */
  ibsCbsClassification: string;
  /** finNFe (finalidade da emissão) */
  purpose: number;
  /** indFinal (consumidor final) */
  finalConsumer: number;
  /** indPres (presença do comprador) */
  buyerPresence: number;
  /** modFrete */
  freightMode: number;
  /** indIEDest (indicador da IE do destinatário) */
  recipientStateRegistrationIndicator: number;
}

export interface RecipientAddress {
  street: string;
  number: string;
  district: string;
  city: string;
  /** Código IBGE do município (7 dígitos), quando cadastrado. */
  cityIbgeCode: string | null;
  uf: string;
  postalCode: string | null;
}

/** Nota de venda de um veículo, montada a partir da venda confirmada. */
export interface SaleInvoiceDraft {
  issuer: { cnpj: string; stateRegistration: string; uf: string };
  recipient: {
    kind: 'person' | 'company';
    document: string;
    name: string;
    stateRegistration: string | null;
    address: RecipientAddress;
  };
  vehicle: {
    description: string;
    chassis: string;
    renavam: string | null;
    plate: string | null;
    manufactureYear: number;
    modelYear: number;
    /** Bem móvel usado (indBemMovelUsado): seminovo. */
    usedGood: boolean;
  };
  /** Valor em centavos (nunca float). */
  amount: number;
  soldOn: string;
  codes: FiscalCodes;
}

/** Resposta do pedido de cancelamento (síncrono na SEFAZ). */
export interface CancellationResult {
  reference: string;
  /** `rejected`: a SEFAZ recusou (ex.: fora do prazo); a nota continua autorizada. */
  status: 'cancelled' | 'rejected';
  sefazCode: string | null;
  sefazMessage: string | null;
}

/** Justificativa do cancelamento: 15 a 255 caracteres (leiaute do evento, campo xJust). */
export const CANCEL_REASON_MIN = 15;
export const CANCEL_REASON_MAX = 255;

/** Resposta da carta de correção (síncrona na SEFAZ). */
export interface CorrectionResult {
  reference: string;
  status: 'authorized' | 'rejected';
  /** Número da carta na nota (devolvido pelo provedor quando autorizada). */
  sequence: number | null;
  sefazCode: string | null;
  sefazMessage: string | null;
}

/** Texto da carta de correção: 15 a 1000 caracteres (documentação da Focus NFe). */
export const CORRECTION_TEXT_MIN = 15;
export const CORRECTION_TEXT_MAX = 1000;

export interface FiscalIssuer {
  readonly provider: FiscalProvider;
  /**
   * Pede a nota. Reenviar a mesma referência não pode gerar outra nota: o provedor
   * deve devolver a situação da que já existe.
   */
  issue(input: {
    reference: string;
    environment: FiscalEnvironment;
    invoice: SaleInvoiceDraft;
  }): Promise<IssuanceResult>;
  /** Situação atual pela nossa referência; null se o provedor não conhece. */
  getStatus(reference: string, environment: FiscalEnvironment): Promise<IssuanceResult | null>;
  /**
   * Cancela uma nota autorizada. Erro de rede ou resposta desconhecida lança exceção: quem
   * chama consulta a nota (`getStatus`) para saber se o cancelamento passou.
   */
  cancel(input: {
    reference: string;
    environment: FiscalEnvironment;
    reason: string;
  }): Promise<CancellationResult>;

  /**
   * Carta de correção de uma nota autorizada. Erro de rede ou resposta desconhecida lança
   * exceção (a consulta da nota não mostra as cartas, então não há como conferir depois).
   */
  correct(input: {
    reference: string;
    environment: FiscalEnvironment;
    text: string;
  }): Promise<CorrectionResult>;

  /** Lê o aviso (webhook) do provedor; null se não for de nota de venda. */
  parseWebhook(payload: unknown): IssuanceResult | null;
}
