import { describe, expect, it } from 'vitest';
import { fakePfx } from '../../test/certificates.js';
import { PfxError, readPfx } from './pfx.js';

const CNPJ = '12ABC34501DE35'; // exemplo oficial da Receita (IN RFB 2.229/2024)

const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return error instanceof PfxError ? error.code : 'other';
  }
  return 'none';
};

describe('readPfx (certificado A1)', () => {
  it('reads holder, CNPJ from the ICP-Brasil otherName, serial, fingerprint and validity', () => {
    const validFrom = new Date('2026-01-01T00:00:00Z');
    const validTo = new Date('2027-01-01T00:00:00Z');
    const info = readPfx(fakePfx({ cnpj: CNPJ, password: 'abc', validFrom, validTo }), 'abc');
    expect(info).toMatchObject({
      holderName: 'LOJA FICTICIA LTDA',
      cnpj: CNPJ,
      validFrom,
      validTo,
    });
    expect(info.serialNumber).toMatch(/^[0-9A-F]+$/);
    expect(info.fingerprintSha256).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  });

  it('falls back to the CNPJ at the end of the common name', () => {
    const info = readPfx(fakePfx({ cnpj: CNPJ, cnpjIn: 'commonName', password: 'x' }), 'x');
    expect(info).toMatchObject({ holderName: 'LOJA FICTICIA LTDA', cnpj: CNPJ });
  });

  it('returns a null CNPJ when the certificate has none (e.g. e-CPF)', () => {
    expect(readPfx(fakePfx({ password: 'x' }), 'x').cnpj).toBeNull();
  });

  it('tells a wrong password apart from an invalid file', () => {
    const pfx = fakePfx({ cnpj: CNPJ, password: 'certa' });
    expect(codeOf(() => readPfx(pfx, 'errada'))).toBe('wrong_password');
    expect(codeOf(() => readPfx(Buffer.from('não é um certificado'), 'x'))).toBe('invalid_file');
    expect(codeOf(() => readPfx(pfx.subarray(0, 100), 'certa'))).toBe('invalid_file');
  });

  it('rejects a file without the private key', () => {
    const pfx = fakePfx({ cnpj: CNPJ, password: 'x', withoutKey: true });
    expect(codeOf(() => readPfx(pfx, 'x'))).toBe('no_private_key');
  });
});
