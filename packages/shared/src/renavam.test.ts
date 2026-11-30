import { describe, expect, it } from 'vitest';
import { isValidRenavam, normalizeRenavam, renavamCheckDigit } from './renavam.js';

describe('renavam', () => {
  it('accepts a valid number and rejects a wrong check digit', () => {
    expect(isValidRenavam('00639884962')).toBe(true);
    expect(isValidRenavam('00639884961')).toBe(false);
    expect(renavamCheckDigit('1234567890')).toBe(0);
  });

  it('pads old 9-digit numbers and strips punctuation', () => {
    expect(normalizeRenavam('639884962')).toBe('00639884962');
    expect(normalizeRenavam('0063988496-2')).toBe('00639884962');
    expect(isValidRenavam(normalizeRenavam('639884962'))).toBe(true);
  });

  it('rejects wrong length, letters and all zeros', () => {
    expect(isValidRenavam('0063988496')).toBe(false);
    expect(isValidRenavam('0063988496A')).toBe(false);
    expect(isValidRenavam('00000000000')).toBe(false);
  });
});
