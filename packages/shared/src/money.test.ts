import { describe, expect, it } from 'vitest';
import { formatBrl, formatBrlInput, moneyFromDecimal, moneyToDecimal, parseBrl } from './money.js';

describe('money', () => {
  it('converts NUMERIC text to cents and back without floats', () => {
    expect(moneyFromDecimal('45000.50')).toBe(4_500_050);
    expect(moneyFromDecimal('45000.5')).toBe(4_500_050);
    expect(moneyFromDecimal('0.07')).toBe(7);
    expect(moneyFromDecimal('999999999999.99')).toBe(99_999_999_999_999);
    expect(moneyToDecimal(4_500_050)).toBe('45000.50');
    expect(moneyToDecimal(7)).toBe('0.07');
    expect(moneyToDecimal(-150)).toBe('-1.50');
    // 0.1 + 0.2 em float daria 0.30000000000000004; em centavos, não.
    expect(moneyToDecimal(moneyFromDecimal('0.10') + moneyFromDecimal('0.20'))).toBe('0.30');
  });

  it('rejects non-integer cents and malformed decimals', () => {
    expect(() => moneyToDecimal(1.5)).toThrow();
    expect(() => moneyFromDecimal('1.234')).toThrow();
    expect(() => moneyFromDecimal('1,50')).toThrow();
  });

  it('parses what people type in reais', () => {
    expect(parseBrl('45.000,50')).toBe(4_500_050);
    expect(parseBrl('R$ 45.000')).toBe(4_500_000);
    expect(parseBrl('45000,5')).toBe(4_500_050);
    expect(parseBrl('45000')).toBe(4_500_000);
    expect(parseBrl('4.50')).toBeNull(); // ponto como decimal: ambíguo, recusado
    expect(parseBrl('abc')).toBeNull();
    expect(parseBrl('')).toBeNull();
  });

  it('formats as Brazilian currency', () => {
    expect(formatBrl(4_500_050)).toBe('R$ 45.000,50');
    expect(formatBrl(5)).toBe('R$ 0,05');
    expect(formatBrl(123_456_789_00)).toBe('R$ 123.456.789,00');
    expect(formatBrlInput(4_500_050)).toBe('45.000,50');
  });
});
