import { Module } from '@nestjs/common';
import { FakeFiscalIssuer, PendingFiscalRules } from '@notamotors/fiscal';
import { AuthModule } from '../auth/auth.module.js';
import { InvoiceIssuanceService } from './invoice-issuance.service.js';
import { FISCAL_ISSUER, FISCAL_RULES } from './tokens.js';

/**
 * Emissão de NF-e. Sem certificado e sem regras validadas: emissor falso e regras pendentes
 * (toda emissão é recusada com a mensagem das regras). Sem rota pública por enquanto.
 */
@Module({
  imports: [AuthModule],
  providers: [
    InvoiceIssuanceService,
    { provide: FISCAL_ISSUER, useValue: new FakeFiscalIssuer() },
    { provide: FISCAL_RULES, useValue: new PendingFiscalRules() },
  ],
  exports: [InvoiceIssuanceService],
})
export class InvoicesModule {}
