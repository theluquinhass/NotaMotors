import { describe, expect, it } from 'vitest';
import { expenseCopyInputSchema, expenseInputSchema, isMonth, shiftMonth } from './expenses.js';

const errors = (input: unknown) =>
  expenseInputSchema.safeParse(input).error?.issues.map((i) => [i.path.join('.'), i.message]);

describe('expenseInputSchema', () => {
  it('parses the amount typed in reais into cents and empty notes into null', () => {
    const p = expenseInputSchema.parse({
      category: 'rent',
      description: ' Aluguel do galpão ',
      amount: '3.500,00',
      month: '2026-11',
      notes: '',
    });
    expect(p).toEqual({
      category: 'rent',
      description: 'Aluguel do galpão',
      amount: 350_000,
      month: '2026-11',
      notes: null,
    });
    // Front e API usam o mesmo schema: a saída passa de novo sem mudar.
    expect(expenseInputSchema.parse(p)).toEqual(p);
  });

  it('explains what is wrong in Portuguese', () => {
    expect(errors({ category: '', description: '', amount: '0', month: '2026-13' })).toEqual([
      ['category', 'Escolha a categoria'],
      ['description', 'Descreva a despesa'],
      ['amount', 'Informe o valor'],
      ['month', 'Mês inválido'],
    ]);
  });

  it('copy input needs a valid month', () => {
    expect(expenseCopyInputSchema.safeParse({ month: '2026-12' }).success).toBe(true);
    expect(expenseCopyInputSchema.safeParse({ month: '2026-12-01' }).success).toBe(false);
  });
});

describe('months', () => {
  it('shifts across years', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-06', -6)).toBe('2025-12');
  });

  it('recognizes AAAA-MM', () => {
    expect(isMonth('2026-11')).toBe(true);
    expect(isMonth('2026-00')).toBe(false);
    expect(isMonth(null)).toBe(false);
  });
});
