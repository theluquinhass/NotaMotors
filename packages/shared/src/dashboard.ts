import type { Money } from './money.js';

/** Período dos resultados, contado em dias do Brasil (relógio do servidor). */
export const FINANCIAL_PERIODS = ['month', 'last_month', 'last_90_days', 'year'] as const;
export type FinancialPeriod = (typeof FINANCIAL_PERIODS)[number];

export const FINANCIAL_PERIOD_LABELS: Record<FinancialPeriod, string> = {
  month: 'Este mês',
  last_month: 'Mês passado',
  last_90_days: 'Últimos 90 dias',
  year: 'Este ano',
};

/**
 * Resultados da loja (só o dono vê). Lucro BRUTO: preço de venda menos o custo do veículo
 * (compra + preparação). Lucro LÍQUIDO: bruto menos as despesas fixas dos meses do período.
 * Os dois antes de impostos e comissões.
 */
export interface FinancialSummaryResponse {
  period: { key: FinancialPeriod; from: string; to: string };
  sales: {
    count: number;
    revenue: Money;
    /** Custo dos veículos vendidos no período (compra + preparação). */
    cost: Money;
    grossProfit: Money;
    averageTicket: Money | null;
  };
  /** Compras no período (inclui veículos recebidos na troca). */
  purchases: { count: number; amount: Money };
  /** Custos de preparação lançados no período. */
  preparationCosts: Money;
  /**
   * Despesas fixas dos meses que começam dentro do período (são lançadas por mês). Em
   * "Últimos 90 dias", conta 3 meses; em "Este mês", o mês inteiro.
   */
  expenses: Money;
  /** Lucro bruto − despesas fixas. */
  netProfit: Money;
  /** Estoque agora (disponível ou reservado). */
  stock: {
    count: number;
    /** Custo total dos veículos em estoque. */
    capital: Money;
    /** Veículos com preço anunciado (base do lucro potencial). */
    pricedCount: number;
    potentialProfit: Money;
  };
  /** Últimos 6 meses, do mais antigo ao atual. `month` = AAAA-MM. */
  monthly: {
    month: string;
    revenue: Money;
    grossProfit: Money;
    expenses: Money;
    netProfit: Money;
  }[];
}
