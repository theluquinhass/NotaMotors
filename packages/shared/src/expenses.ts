import { z } from 'zod';
import type { Money } from './money.js';
import { optionalTextSchema, positiveMoneySchema } from './stock.js';

/**
 * Despesas fixas da loja (aluguel, salários...). Contam pelo mês de competência, não por dia:
 * são a base do lucro líquido do painel. Só o dono vê e lança.
 */
export const EXPENSE_CATEGORIES = [
  'rent',
  'payroll',
  'utilities',
  'marketing',
  'services',
  'bank_fees',
  'other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  rent: 'Aluguel',
  payroll: 'Salários e encargos',
  utilities: 'Luz, água e internet',
  marketing: 'Anúncios e portais',
  services: 'Contador, sistemas e serviços',
  bank_fees: 'Tarifas e juros',
  other: 'Outras',
};

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Mês "AAAA-MM". */
export const monthSchema = (message: string) =>
  z.string({ error: message }).regex(MONTH, { error: message });

export const isMonth = (v: string | null | undefined): v is string => !!v && MONTH.test(v);

/** Mês anterior e seguinte de "AAAA-MM", sem relógio nem fuso. */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

export const expenseInputSchema = z.object({
  category: z.enum(EXPENSE_CATEGORIES, { error: 'Escolha a categoria' }),
  description: z
    .string({ error: 'Descreva a despesa' })
    .trim()
    .min(1, { error: 'Descreva a despesa' })
    .max(160, { error: 'Máximo de 160 caracteres' }),
  amount: positiveMoneySchema('Informe o valor'),
  month: monthSchema('Mês inválido'),
  notes: optionalTextSchema(2000),
});

export type ExpenseFormValues = z.input<typeof expenseInputSchema>;
export type ExpenseInput = z.infer<typeof expenseInputSchema>;

/** Copiar as despesas do mês anterior para `month` (que precisa estar vazio). */
export const expenseCopyInputSchema = z.object({ month: monthSchema('Mês inválido') });
export type ExpenseCopyInput = z.infer<typeof expenseCopyInputSchema>;

export interface ExpenseResponse {
  id: string;
  category: ExpenseCategory;
  description: string;
  amount: Money;
  month: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExpenseMonthResponse {
  month: string;
  items: ExpenseResponse[];
  total: Money;
}
