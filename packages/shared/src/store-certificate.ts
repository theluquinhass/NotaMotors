import { z } from 'zod';

/** Limite do arquivo .pfx/.p12. Um certificado A1 com a cadeia tem poucos KB. */
export const CERTIFICATE_MAX_BYTES = 50 * 1024;

/** A partir de quantos dias para vencer a tela avisa que é hora de renovar. */
export const CERTIFICATE_EXPIRY_WARNING_DAYS = 30;

const base64 = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * Envio do certificado digital A1 (arquivo .pfx ou .p12 e a senha dele).
 * O arquivo vai em base64 no JSON: é pequeno e dispensa upload multipart.
 */
export const storeCertificateInputSchema = z.object({
  fileBase64: z
    .string({ error: 'Escolha o arquivo do certificado' })
    .min(1, { error: 'Escolha o arquivo do certificado' })
    .regex(base64, { error: 'Arquivo inválido' })
    // base64 ocupa 4/3 do tamanho original
    .max(Math.ceil(CERTIFICATE_MAX_BYTES / 3) * 4, {
      error: 'Arquivo grande demais para um certificado A1 (máximo 50 KB)',
    }),
  password: z
    .string({ error: 'Informe a senha do certificado' })
    .min(1, { error: 'Informe a senha do certificado' })
    .max(200, { error: 'Senha longa demais' }),
});

export type StoreCertificateInput = z.infer<typeof storeCertificateInputSchema>;

/** Dados legíveis do certificado ativo. O arquivo e a senha nunca saem da API. */
export interface StoreCertificateSummary {
  holderName: string;
  cnpj: string;
  serialNumber: string;
  fingerprintSha256: string;
  /** ISO 8601 (UTC) */
  validFrom: string;
  /** ISO 8601 (UTC) */
  validTo: string;
  /** Dias inteiros até vencer, pelo relógio do servidor; negativo se já venceu. */
  daysToExpire: number;
  /** O CNPJ do certificado é o mesmo da empresa cadastrada. */
  matchesStoreCnpj: boolean;
  uploadedAt: string;
}
