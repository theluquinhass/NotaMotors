/**
 * Dinheiro sempre em centavos inteiros (nunca float). O banco guarda NUMERIC(14,2);
 * a conversão acontece só na camada de repositório, por texto, sem passar por float.
 */
export type Money = number;

/** Maior valor que cabe em NUMERIC(14,2): 999.999.999.999,99. */
export const MAX_MONEY: Money = 99_999_999_999_999;

export function isMoney(value: unknown): value is Money {
  return Number.isSafeInteger(value) && Math.abs(value as number) <= MAX_MONEY;
}

/** "45000.5" ou "45000.50" (NUMERIC do Postgres) → 4500050. */
export function moneyFromDecimal(value: string): Money {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) throw new Error(`Valor decimal inválido: ${value}`);
  const [, sign, int, frac = ''] = match;
  const cents = Number(int) * 100 + Number(frac.padEnd(2, '0'));
  return sign ? -cents : cents;
}

/** 4500050 → "45000.50" (para gravar em NUMERIC). */
export function moneyToDecimal(cents: Money): string {
  if (!isMoney(cents)) throw new Error(`Centavos inválidos: ${cents}`);
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/**
 * Valor digitado em reais → centavos. Aceita "45.000,50", "45000,5", "R$ 45.000" e "45000".
 * Ponto é separador de milhar; vírgula é decimal. Retorna null se não for um valor válido.
 */
export function parseBrl(value: string): Money | null {
  const clean = value.replace(/R\$|\s/g, '');
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+(,\d{1,2})?$/.test(clean)) return null;
  const [int = '0', frac = ''] = clean.replace(/\./g, '').split(',');
  const cents = Number(int) * 100 + Number(frac.padEnd(2, '0'));
  return isMoney(cents) ? cents : null;
}

/** 4500050 → "R$ 45.000,50". */
export function formatBrl(cents: Money): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const int = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}R$ ${int},${String(abs % 100).padStart(2, '0')}`;
}

/** 4500050 → "45.000,50" (para preencher formulário). */
export function formatBrlInput(cents: Money): string {
  return formatBrl(cents).replace(/^-?R\$ /, cents < 0 ? '-' : '');
}
