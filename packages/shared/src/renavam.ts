/**
 * RENAVAM: 10 dígitos + 1 verificador (módulo 11, pesos 3,2,9,8,7,6,5,4,3,2).
 * Números antigos de 9 dígitos são completados com zeros à esquerda.
 */

const WEIGHTS = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

export function normalizeRenavam(value: string): string {
  const digits = value.replace(/\D/g, '');
  return digits.length === 9 || digits.length === 10 ? digits.padStart(11, '0') : digits;
}

/** Dígito verificador para os 10 primeiros dígitos. */
export function renavamCheckDigit(base10: string): number {
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(base10[i]) * WEIGHTS[i]!;
  const rest = (sum * 10) % 11;
  return rest === 10 ? 0 : rest;
}

export function isValidRenavam(renavam: string): boolean {
  if (!/^[0-9]{11}$/.test(renavam)) return false;
  if (/^0+$/.test(renavam)) return false;
  return Number(renavam[10]) === renavamCheckDigit(renavam.slice(0, 10));
}
