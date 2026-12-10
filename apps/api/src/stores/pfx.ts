import { X509Certificate } from 'node:crypto';
import forge from 'node-forge';

/** OID ICP-Brasil do CNPJ da pessoa jurídica titular, no "otherName" do subjectAltName. */
const OID_ICP_BRASIL_CNPJ = '2.16.76.1.3.3';
const CNPJ = /[0-9A-Z]{12}[0-9]{2}/;

export type PfxErrorCode = 'invalid_file' | 'wrong_password' | 'no_private_key';

export class PfxError extends Error {
  constructor(readonly code: PfxErrorCode) {
    super(code);
  }
}

export interface PfxInfo {
  /** Nome do titular (CN sem o ":CNPJ" do final). */
  holderName: string;
  /** CNPJ do titular; null se o certificado não trouxer (ex.: e-CPF). */
  cnpj: string | null;
  serialNumber: string;
  fingerprintSha256: string;
  validFrom: Date;
  validTo: Date;
}

/**
 * Abre um certificado A1 (.pfx/.p12) com a senha e devolve os dados do certificado do
 * titular: o que tem a chave privada correspondente. Nada aqui é registrado em log.
 */
export function readPfx(file: Buffer, password: string): PfxInfo {
  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    const asn1 = forge.asn1.fromDer(forge.util.createBuffer(file.toString('binary')));
    p12 = openPkcs12(asn1, password);
  } catch (error) {
    if (error instanceof PfxError) throw error;
    throw new PfxError('invalid_file');
  }

  const shrouded = forge.pki.oids.pkcs8ShroudedKeyBag!;
  const plainKey = forge.pki.oids.keyBag!;
  const certBag = forge.pki.oids.certBag!;
  const keys = [
    ...(p12.getBags({ bagType: shrouded })[shrouded] ?? []),
    ...(p12.getBags({ bagType: plainKey })[plainKey] ?? []),
  ]
    .map((bag) => bag.key as forge.pki.rsa.PrivateKey | undefined)
    .filter((key): key is forge.pki.rsa.PrivateKey => key !== undefined && 'n' in key);
  const certs = (p12.getBags({ bagType: certBag })[certBag] ?? [])
    .map((bag) => bag.cert)
    .filter((cert): cert is forge.pki.Certificate => cert !== undefined && cert !== null);

  // Certificados ICP-Brasil A1 usam RSA: o do titular tem o mesmo módulo da chave privada.
  const cert = certs.find((c) => {
    const pub = c.publicKey as forge.pki.rsa.PublicKey;
    return keys.some((k) => pub.n !== undefined && pub.n.equals(k.n));
  });
  if (!cert) throw new PfxError('no_private_key');

  const der = Buffer.from(forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes(), 'binary');
  const x509 = new X509Certificate(der);
  const commonName = String(cert.subject.getField('CN')?.value ?? '');

  return {
    holderName: holderNameFrom(commonName),
    cnpj: cnpjFromAltName(cert) ?? cnpjFromCommonName(commonName),
    serialNumber: x509.serialNumber.toUpperCase(),
    fingerprintSha256: x509.fingerprint256,
    validFrom: new Date(x509.validFrom),
    validTo: new Date(x509.validTo),
  };
}

function openPkcs12(asn1: forge.asn1.Asn1, password: string): forge.pkcs12.Pkcs12Pfx {
  try {
    return forge.pkcs12.pkcs12FromAsn1(asn1, true, password);
  } catch (error) {
    // O node-forge avisa senha errada pela falha na verificação do MAC.
    const message = error instanceof Error ? error.message : '';
    if (/MAC could not be verified|Invalid password/i.test(message)) {
      throw new PfxError('wrong_password');
    }
    throw new PfxError('invalid_file');
  }
}

/** "LOJA FICTICIA LTDA:12345678000195" → "LOJA FICTICIA LTDA" */
function holderNameFrom(commonName: string): string {
  return commonName.replace(/:[0-9A-Z]{14}$/, '').trim() || commonName;
}

function cnpjFromCommonName(commonName: string): string | null {
  const match = /:([0-9A-Z]{12}[0-9]{2})$/.exec(commonName);
  return match?.[1] ?? null;
}

/** CNPJ no otherName 2.16.76.1.3.3 do subjectAltName (padrão ICP-Brasil para e-CNPJ). */
function cnpjFromAltName(cert: forge.pki.Certificate): string | null {
  const ext = cert.getExtension('subjectAltName') as
    { altNames?: { type: number; value: unknown }[] } | undefined;
  for (const altName of ext?.altNames ?? []) {
    if (altName.type !== 0 || !Array.isArray(altName.value)) continue;
    const [oid, explicit] = altName.value as forge.asn1.Asn1[];
    if (!oid || typeof oid.value !== 'string') continue;
    if (forge.asn1.derToOid(oid.value) !== OID_ICP_BRASIL_CNPJ) continue;
    const inner = Array.isArray(explicit?.value) ? explicit.value[0] : undefined;
    const text = typeof inner?.value === 'string' ? inner.value : '';
    const match = CNPJ.exec(text.toUpperCase());
    if (match) return match[0];
  }
  return null;
}
