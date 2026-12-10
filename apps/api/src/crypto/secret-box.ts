import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;

/**
 * Criptografia de segredos guardados no banco (certificado A1 e a senha dele).
 * AES-256-GCM; o "contexto" (ex.: loja + campo) entra como dado autenticado, então um
 * segredo copiado para outra loja ou outro campo não abre.
 *
 * Formato: [versão 1 byte][IV 12 bytes][tag 16 bytes][texto cifrado].
 */
export class SecretBox {
  private constructor(private readonly key: Buffer) {}

  /** Chave de 32 bytes em base64 (gerar com `openssl rand -base64 32`). */
  static fromBase64Key(value: string | undefined, envName: string): SecretBox {
    const key = Buffer.from(value ?? '', 'base64');
    if (key.length !== 32) {
      throw new Error(
        `${envName} ausente ou inválida: use 32 bytes em base64 (openssl rand -base64 32)`,
      );
    }
    return new SecretBox(key);
  }

  seal(plain: Buffer, context: string): Buffer {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(context, 'utf8'));
    const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
    return Buffer.concat([Buffer.of(VERSION), iv, cipher.getAuthTag(), encrypted]);
  }

  open(sealed: Buffer, context: string): Buffer {
    if (sealed.length < 1 + IV_BYTES + TAG_BYTES || sealed[0] !== VERSION) {
      throw new Error('Segredo em formato desconhecido');
    }
    const iv = sealed.subarray(1, 1 + IV_BYTES);
    const tag = sealed.subarray(1 + IV_BYTES, 1 + IV_BYTES + TAG_BYTES);
    const decipher = createDecipheriv('aes-256-gcm', this.key, iv);
    decipher.setAAD(Buffer.from(context, 'utf8'));
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(sealed.subarray(1 + IV_BYTES + TAG_BYTES)),
      decipher.final(),
    ]);
  }
}

export type Sealer = Pick<SecretBox, 'seal' | 'open'>;

export const CERTIFICATE_SECRET_BOX = Symbol('CERTIFICATE_SECRET_BOX');

/**
 * A chave é lida só quando um certificado é gravado ou aberto: sem ela, o resto da API
 * funciona e só o envio do certificado falha, com a mensagem acima no log.
 */
export function lazyCertificateSecretBox(): Sealer {
  let box: SecretBox | undefined;
  const get = () =>
    (box ??= SecretBox.fromBase64Key(
      process.env.CERTIFICATE_ENCRYPTION_KEY,
      'CERTIFICATE_ENCRYPTION_KEY',
    ));
  return {
    seal: (plain, context) => get().seal(plain, context),
    open: (sealed, context) => get().open(sealed, context),
  };
}
