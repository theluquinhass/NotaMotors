import { describe, expect, it } from 'vitest';
import { isValidNfeKey, normalizeNfeKey } from './nfe-key.js';

describe('nfe key', () => {
  // Exemplo do Manual de Orientação do Contribuinte.
  const example = '52060433009911002506550120000007800267301615';

  it('accepts the official example and rejects a wrong check digit', () => {
    expect(isValidNfeKey(example)).toBe(true);
    expect(isValidNfeKey(`${example.slice(0, 43)}4`)).toBe(false);
  });

  it('strips spaces and rejects wrong length', () => {
    expect(normalizeNfeKey('5206 0433 0099 1100 2506 5501 2000 0007 8002 6730 1615')).toBe(example);
    expect(isValidNfeKey(example.slice(0, 43))).toBe(false);
  });
});
