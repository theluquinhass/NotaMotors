import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  formatCnpj,
  type StoreCertificateInput,
  type StoreFiscalResponse,
} from '@notamotors/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { AuthContext } from '../auth/auth-context.js';
import { CERTIFICATE_SECRET_BOX, type Sealer } from '../crypto/secret-box.js';
import type { Database } from '../db/client.js';
import { DATABASE } from '../db/database.module.js';
import { isUniqueViolation } from '../db/errors.js';
import { storeCertificates, stores } from '../db/schema/index.js';
import { withTenant, type Tx } from '../db/tenant.js';
import { PfxError, readPfx, type PfxErrorCode } from './pfx.js';
import { StoreFiscalService } from './store-fiscal.service.js';

const PFX_ERRORS: Record<PfxErrorCode, { field: 'fileBase64' | 'password'; message: string }> = {
  invalid_file: {
    field: 'fileBase64',
    message: 'Arquivo inválido: envie o certificado A1 no formato .pfx ou .p12',
  },
  wrong_password: { field: 'password', message: 'Senha do certificado incorreta' },
  no_private_key: {
    field: 'fileBase64',
    message: 'O arquivo não tem a chave privada do certificado. Exporte o A1 com a chave privada',
  },
};

/** Contexto autenticado da criptografia: o segredo só abre na mesma loja e no mesmo campo. */
export const certificateSecretContext = (storeId: string, field: 'pfx' | 'password') =>
  `store_certificates:${storeId}:${field}`;

const brDate = (date: Date) => date.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

const invalid = (field: 'fileBase64' | 'password', message: string) =>
  new UnprocessableEntityException({ message, fields: { [field]: [message] } });

/**
 * Certificado digital A1 da loja. Confere senha, validade e CNPJ antes de guardar.
 * O arquivo e a senha nunca voltam nas respostas nem aparecem em log.
 */
@Injectable()
export class StoreCertificateService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CERTIFICATE_SECRET_BOX) private readonly box: Sealer,
    private readonly fiscal: StoreFiscalService,
  ) {}

  async upload(auth: AuthContext, input: StoreCertificateInput): Promise<StoreFiscalResponse> {
    const file = Buffer.from(input.fileBase64, 'base64');
    let info;
    try {
      info = readPfx(file, input.password);
    } catch (error) {
      if (!(error instanceof PfxError)) throw error;
      const { field, message } = PFX_ERRORS[error.code];
      throw new BadRequestException({ message, fields: { [field]: [message] } });
    }

    try {
      return await withTenant(this.db, auth, async (tx) => {
        const [store] = await tx
          .select({ cnpj: stores.cnpj, now: sql<string>`now()` })
          .from(stores)
          .where(eq(stores.id, auth.storeId))
          .limit(1);
        if (!store) throw new Error('Loja do contexto não encontrada');
        const now = new Date(store.now);

        if (!store.cnpj) {
          throw invalid(
            'fileBase64',
            'Informe o CNPJ da empresa antes de enviar o certificado digital',
          );
        }
        if (!info.cnpj) {
          throw invalid(
            'fileBase64',
            'Não encontramos CNPJ neste certificado. Use o e-CNPJ A1 da empresa (não o e-CPF)',
          );
        }
        if (info.cnpj !== store.cnpj) {
          throw invalid(
            'fileBase64',
            `Este certificado é do CNPJ ${formatCnpj(info.cnpj)}, diferente do CNPJ da empresa (${formatCnpj(store.cnpj)})`,
          );
        }
        if (info.validTo <= now) {
          throw invalid('fileBase64', `Certificado vencido em ${brDate(info.validTo)}`);
        }
        if (info.validFrom > now) {
          throw invalid(
            'fileBase64',
            `Certificado válido só a partir de ${brDate(info.validFrom)}`,
          );
        }

        await this.deactivateCurrent(tx, auth.storeId);
        await tx.insert(storeCertificates).values({
          storeId: auth.storeId,
          holderName: info.holderName,
          cnpj: info.cnpj,
          serialNumber: info.serialNumber,
          fingerprintSha256: info.fingerprintSha256,
          validFrom: info.validFrom,
          validTo: info.validTo,
          pfxEncrypted: this.box.seal(file, certificateSecretContext(auth.storeId, 'pfx')),
          passwordEncrypted: this.box.seal(
            Buffer.from(input.password, 'utf8'),
            certificateSecretContext(auth.storeId, 'password'),
          ),
          createdBy: auth.userId,
        });
        return this.fiscal.syncAndRead(tx, auth.storeId);
      });
    } catch (error) {
      if (isUniqueViolation(error, 'store_certificates_active_uq')) {
        throw new ConflictException('Outro certificado foi enviado ao mesmo tempo. Tente de novo');
      }
      throw error;
    }
  }

  /** Remove o certificado ativo: apaga arquivo e senha e guarda só os dados legíveis. */
  remove(auth: AuthContext): Promise<StoreFiscalResponse> {
    return withTenant(this.db, auth, async (tx) => {
      const removed = await this.deactivateCurrent(tx, auth.storeId);
      if (!removed) throw new NotFoundException('A empresa não tem certificado digital enviado');
      return this.fiscal.syncAndRead(tx, auth.storeId);
    });
  }

  private async deactivateCurrent(tx: Tx, storeId: string): Promise<boolean> {
    const rows = await tx
      .update(storeCertificates)
      .set({ deactivatedAt: sql`now()`, pfxEncrypted: null, passwordEncrypted: null })
      .where(and(eq(storeCertificates.storeId, storeId), isNull(storeCertificates.deactivatedAt)))
      .returning({ id: storeCertificates.id });
    return rows.length > 0;
  }
}
