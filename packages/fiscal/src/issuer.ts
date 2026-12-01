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
 * (FiscalRules); nunca têm valor padrão no código.
 */
export interface FiscalCodes {
  operationNature: string;
  cfop: string;
  ncm: string;
  icmsSituation: string;
  ibsCbsSituation: string;
  ibsCbsClassification: string;
}

/** Nota de venda de um veículo, montada a partir da venda confirmada. */
export interface SaleInvoiceDraft {
  issuer: { cnpj: string; stateRegistration: string; uf: string };
  recipient: { kind: 'person' | 'company'; document: string; name: string };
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
