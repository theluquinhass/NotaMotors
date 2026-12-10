import { pgEnum } from 'drizzle-orm/pg-core';

export const fiscalStatus = pgEnum('fiscal_status', ['incomplete', 'complete']);

export const membershipRole = pgEnum('membership_role', ['owner', 'seller']);

export const subscriptionStatus = pgEnum('subscription_status', [
  'trialing',
  'active',
  'past_due',
  'canceled',
]);

export const taxRegime = pgEnum('tax_regime', ['simples', 'regular']);

/** PF (pessoa física, CPF) ou PJ (pessoa jurídica, CNPJ). */
export const partyKind = pgEnum('party_kind', ['person', 'company']);

/** Carro ou moto (motos entram de fato na etapa 2). */
export const vehicleCategory = pgEnum('vehicle_category', ['car', 'motorcycle']);

/** Lista própria; o código de combustível da NF-e (tabela do Denatran) fica para o marco 2. */
export const vehicleFuel = pgEnum('vehicle_fuel', [
  'flex',
  'gasoline',
  'ethanol',
  'diesel',
  'electric',
  'hybrid',
  'other',
]);

/** Estados da entrada de estoque. `sold` só é usado pela venda. */
export const stockStatus = pgEnum('stock_status', ['available', 'reserved', 'sold']);

/** Compra direta ou veículo recebido na troca (criado pela venda). */
export const acquisitionKind = pgEnum('acquisition_kind', ['purchase', 'trade_in']);

/** Tipo fiscal do vendedor copiado na data da compra. */
export const sellerFiscalType = pgEnum('seller_fiscal_type', [
  'person',
  'mei',
  'company_simples',
  'company_regular',
]);

/** Quem emitiu a nota de entrada. */
export const invoiceIssuer = pgEnum('invoice_issuer', ['store', 'seller']);

/** RENAVE: como o vendedor assinou a transferência (Res. Contran 1.026/2026, art. 15, VIII). */
export const sellerSignatureKind = pgEnum('seller_signature_kind', ['electronic', 'notarized']);

/** RENAVE: identificação prévia ou vistoria de entrada (art. 15, II e parágrafo único). */
export const entryCheckKind = pgEnum('entry_check_kind', ['prior_identification', 'inspection']);

/** Categoria do custo de preparação (só organização e relatório, sem efeito fiscal). */
export const preparationCostCategory = pgEnum('preparation_cost_category', [
  'mechanical',
  'bodywork',
  'cleaning',
  'parts',
  'documentation',
  'other',
]);

export const saleStatus = pgEnum('sale_status', ['draft', 'confirmed', 'cancelled']);

export const paymentMethod = pgEnum('payment_method', [
  'pix',
  'cash',
  'financing',
  'card',
  'transfer',
  'trade_in',
]);

export const fiscalProvider = pgEnum('fiscal_provider', ['fake', 'focus_nfe']);

export const fiscalEnvironment = pgEnum('fiscal_environment', ['homologation', 'production']);

/** Pedido de nota: requested (gravado, ainda sem resposta) → processing → authorized/rejected/failed. */
export const issuanceStatus = pgEnum('issuance_status', [
  'requested',
  'processing',
  'authorized',
  'rejected',
  'failed',
  'cancelled',
]);

/** Categoria da despesa fixa da loja (organização e relatório; sem efeito fiscal). */
export const expenseCategory = pgEnum('expense_category', [
  'rent',
  'payroll',
  'utilities',
  'marketing',
  'services',
  'bank_fees',
  'other',
]);

/** Resposta da SEFAZ a uma carta de correção. */
export const correctionStatus = pgEnum('correction_status', ['authorized', 'rejected']);
