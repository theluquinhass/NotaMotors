/**
 * Chave de acesso da NF-e: 44 dígitos, o último é verificador (módulo 11, pesos 2 a 9
 * da direita para a esquerda; resto 0 ou 1 → dígito 0). Manual de Orientação do Contribuinte.
 */

export function normalizeNfeKey(value: string): string {
  return value.replace(/\D/g, '');
}

export function nfeKeyCheckDigit(base43: string): number {
  let sum = 0;
  let weight = 2;
  for (let i = base43.length - 1; i >= 0; i--) {
    sum += Number(base43[i]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

export function isValidNfeKey(key: string): boolean {
  if (!/^[0-9]{44}$/.test(key)) return false;
  return Number(key[43]) === nfeKeyCheckDigit(key.slice(0, 43));
}
