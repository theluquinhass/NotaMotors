/**
 * Emissor fiscal ("EmissorFiscal" no CLAUDE.md): a API fiscal (Focus NFe recomendada,
 * ver docs/api-fiscal.md) fica atrás desta interface. Trocar de provedor não muda o resto.
 */

/** Durante o desenvolvimento, só homologação (regra do CLAUDE.md). */
export type FiscalEnvironment = 'homologation' | 'production';

export type FiscalProvider = 'fake' | 'focus_nfe';

/** Situação devolvida pelo provedor. `processing`: a SEFAZ ainda não respondeu. */
export type IssuerStatus = 'processing' | 'authorized' | 'rejected' | 'failed';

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
  /** Lê o aviso (webhook) do provedor; null se não for de nota de venda. */
  parseWebhook(payload: unknown): IssuanceResult | null;
}
