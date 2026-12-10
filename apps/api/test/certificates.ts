import { generateKeyPairSync } from 'node:crypto';
import forge from 'node-forge';

const DAY = 86_400_000;

let keyPair: { privateKey: forge.pki.rsa.PrivateKey; publicKey: forge.pki.rsa.PublicKey } | null =
  null;

/** Uma chave RSA por execução: gerar no node:crypto é rápido; o node-forge só monta o .pfx. */
function testKeyPair() {
  if (!keyPair) {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
    const key = forge.pki.privateKeyFromPem(pem) as forge.pki.rsa.PrivateKey;
    keyPair = { privateKey: key, publicKey: forge.pki.setRsaPublicKey(key.n, key.e) };
  }
  return keyPair;
}

/** otherName ICP-Brasil (2.16.76.1.3.3) com o CNPJ, como num e-CNPJ de verdade. */
function cnpjAltName(cnpj: string): forge.asn1.Asn1 {
  const { asn1 } = forge;
  const otherName = asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, true, [
    asn1.create(
      asn1.Class.UNIVERSAL,
      asn1.Type.OID,
      false,
      asn1.oidToDer('2.16.76.1.3.3').getBytes(),
    ),
    asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, true, [
      asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OCTETSTRING, false, cnpj),
    ]),
  ]);
  return asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [otherName]);
}

export interface FakeCertificateOptions {
  cnpj?: string | null;
  holderName?: string;
  password?: string;
  /** Onde o CNPJ aparece: no subjectAltName (padrão ICP-Brasil) ou só no CN. */
  cnpjIn?: 'altName' | 'commonName';
  validFrom?: Date;
  validTo?: Date;
  /** Sem a chave privada (só o certificado), para testar o arquivo incompleto. */
  withoutKey?: boolean;
}

/** Certificado A1 fictício e autoassinado (LGPD: nenhum dado real). Devolve o .pfx. */
export function fakePfx(options: FakeCertificateOptions = {}): Buffer {
  const {
    cnpj = null,
    holderName = 'LOJA FICTICIA LTDA',
    password = 'senha-do-certificado',
    cnpjIn = 'altName',
    validFrom = new Date(Date.now() - DAY),
    validTo = new Date(Date.now() + 365 * DAY),
    withoutKey = false,
  } = options;
  const keys = testKeyPair();

  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '0' + forge.util.bytesToHex(forge.random.getBytesSync(8));
  cert.validity.notBefore = validFrom;
  cert.validity.notAfter = validTo;
  const cn = cnpj && cnpjIn === 'commonName' ? `${holderName}:${cnpj}` : holderName;
  const subject = [
    { name: 'countryName', value: 'BR' },
    { name: 'organizationName', value: 'ICP-Brasil' },
    { name: 'commonName', value: cn },
  ];
  cert.setSubject(subject);
  cert.setIssuer(subject);
  if (cnpj && cnpjIn === 'altName') {
    cert.setExtensions([
      { name: 'subjectAltName', value: forge.asn1.toDer(cnpjAltName(cnpj)).getBytes() },
    ]);
  }
  cert.sign(keys.privateKey, forge.md.sha256.create());

  const p12 = forge.pkcs12.toPkcs12Asn1(withoutKey ? null : keys.privateKey, [cert], password, {
    algorithm: '3des',
  });
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary');
}
