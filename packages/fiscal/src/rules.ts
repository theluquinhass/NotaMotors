import type { FiscalCodes } from './issuer.js';

export interface FiscalRuleContext {
  uf: string;
  taxRegime: 'simples' | 'regular' | null;
  usedGood: boolean;
  soldOn: string;
  /** Alguns códigos (consumidor final, indicador da IE) dependem de quem compra. */
  buyer: { kind: 'person' | 'company'; hasStateRegistration: boolean };
}

export type FiscalRuleResult =
  { validated: true; codes: FiscalCodes } | { validated: false; reason: string };

/** Regras fiscais por estado, regime e data de vigência. */
export interface FiscalRules {
  codesFor(context: FiscalRuleContext): FiscalRuleResult;
}

export const RULES_PENDING_MESSAGE =
  'Regras fiscais aguardando validação do contador (docs/pendencias-contador.md, item 2)';

/**
 * Enquanto não houver regra validada por contador, nenhuma nota é emitida.
 * NÃO inventar CFOP, NCM, CST ou cClassTrib (CLAUDE.md, "Regras fiscais").
 */
export class PendingFiscalRules implements FiscalRules {
  codesFor(): FiscalRuleResult {
    return { validated: false, reason: RULES_PENDING_MESSAGE };
  }
}
