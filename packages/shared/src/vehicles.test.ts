import { describe, expect, it } from 'vitest';
import { formatPlate, vehicleInputSchema } from './vehicles.js';

// Dados fictícios.
const base = {
  category: 'car',
  chassis: '9bw zzz377-vt004251',
  brand: ' Volkswagen ',
  model: 'Gol',
  manufactureYear: '2019',
  modelYear: 2020,
};

const fieldErrors = (input: unknown) =>
  vehicleInputSchema.safeParse(input).error?.issues.map((i) => [i.path.join('.'), i.message]);

describe('vehicleInputSchema', () => {
  it('normalizes chassis, plate, RENAVAM and years; empty optional fields become null', () => {
    const v = vehicleInputSchema.parse({
      ...base,
      plate: 'abc-1234',
      renavam: '639884962',
      version: '',
      color: ' ',
      fuel: '',
    });
    expect(v).toMatchObject({
      chassis: '9BWZZZ377VT004251',
      plate: 'ABC1234',
      renavam: '00639884962',
      brand: 'Volkswagen',
      manufactureYear: 2019,
      modelYear: 2020,
      version: null,
      color: null,
      fuel: null,
    });
  });

  it('accepts a Mercosul plate and a 0 km without plate or RENAVAM', () => {
    expect(vehicleInputSchema.parse({ ...base, plate: 'abc1d23' }).plate).toBe('ABC1D23');
    const zeroKm = vehicleInputSchema.parse(base);
    expect([zeroKm.plate, zeroKm.renavam]).toEqual([null, null]);
  });

  it('rejects chassis with wrong length or with I, O, Q', () => {
    expect(fieldErrors({ ...base, chassis: '9BWZZZ377VT00425' })?.[0]?.[0]).toBe('chassis');
    expect(fieldErrors({ ...base, chassis: '9BWZZZ377VT00425O' })?.[0]?.[0]).toBe('chassis');
    expect(fieldErrors({ ...base, chassis: '' })).toEqual([['chassis', 'Informe o chassi']]);
  });

  it('rejects invalid plate and RENAVAM', () => {
    expect(fieldErrors({ ...base, plate: 'AB12345' })).toEqual([
      ['plate', 'Placa inválida (ABC1234 ou ABC1D23)'],
    ]);
    expect(fieldErrors({ ...base, renavam: '00639884961' })).toEqual([
      ['renavam', 'RENAVAM inválido'],
    ]);
  });

  it('checks the years', () => {
    expect(fieldErrors({ ...base, modelYear: 2022 })).toEqual([
      ['modelYear', 'Ano do modelo deve ser o de fabricação ou o seguinte'],
    ]);
    const future = new Date().getFullYear() + 2;
    expect(fieldErrors({ ...base, manufactureYear: future, modelYear: future })).toEqual([
      ['manufactureYear', 'Ano de fabricação inválido'],
    ]);
    expect(fieldErrors({ ...base, manufactureYear: '', modelYear: 2020 })?.[0]?.[0]).toBe(
      'manufactureYear',
    );
  });

  it('formats only the old plate with a hyphen', () => {
    expect(formatPlate('ABC1234')).toBe('ABC-1234');
    expect(formatPlate('ABC1D23')).toBe('ABC1D23');
  });
});
