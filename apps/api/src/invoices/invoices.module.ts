import { Module } from '@nestjs/common';
import {
  FakeFiscalIssuer,
  FocusNfeIssuer,
  PendingFiscalRules,
  type FiscalIssuer,
} from '@notamotors/fiscal';
import { AuthModule } from '../auth/auth.module.js';
import { FocusNfeWebhookController } from './focus-nfe-webhook.controller.js';
import { InvoiceIssuanceService } from './invoice-issuance.service.js';
import { FISCAL_ISSUER, FISCAL_RULES } from './tokens.js';

/**
 * Com `FOCUS_NFE_TOKEN_HOMOLOGACAO`, a Focus NFe em homologação (o código não tem o endereço
 * de produção); sem ele, o emissor falso. Enquanto as regras fiscais não forem validadas por
 * contador, toda emissão é recusada antes de chegar ao emissor. Rota pública só a do webhook
 * (POST /api/webhooks/focus-nfe), protegida por FOCUS_NFE_WEBHOOK_SECRET.
 */
export function fiscalIssuerFromEnv(env: NodeJS.ProcessEnv = process.env): FiscalIssuer {
  const token = env.FOCUS_NFE_TOKEN_HOMOLOGACAO;
  return token ? new FocusNfeIssuer({ token }) : new FakeFiscalIssuer();
}

@Module({
  imports: [AuthModule],
  controllers: [FocusNfeWebhookController],
  providers: [
    InvoiceIssuanceService,
    { provide: FISCAL_ISSUER, useFactory: () => fiscalIssuerFromEnv() },
    { provide: FISCAL_RULES, useValue: new PendingFiscalRules() },
  ],
  exports: [InvoiceIssuanceService],
})
export class InvoicesModule {}
