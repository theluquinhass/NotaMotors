import { createHash, timingSafeEqual } from 'node:crypto';
import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../auth/public.decorator.js';
import { InvoiceIssuanceService } from './invoice-issuance.service.js';

/** Compara sem vazar pelo tempo de resposta quantos caracteres batem (nem o tamanho). */
function sameSecret(received: string, expected: string): boolean {
  const digest = (v: string) => createHash('sha256').update(v, 'utf8').digest();
  return timingSafeEqual(digest(received), digest(expected));
}

/**
 * Aviso da Focus NFe quando uma nota muda de situação (evento `nfe`).
 *
 * Cadastro na Focus (uma vez, com o token): `POST /v2/hooks` com `event: "nfe"`, a URL desta
 * rota e `authorization` = valor de FOCUS_NFE_WEBHOOK_SECRET. A Focus manda esse valor no
 * cabeçalho Authorization. Detalhes em docs/api-fiscal.md.
 *
 * Sem sessão (a chamada vem da Focus): a autenticação é o segredo. O corpo não é tomado como
 * verdade; o serviço consulta a nota na Focus antes de gravar.
 */
@Controller('webhooks')
export class FocusNfeWebhookController {
  constructor(private readonly issuances: InvoiceIssuanceService) {}

  @Public()
  @Post('focus-nfe')
  @HttpCode(HttpStatus.OK)
  async receive(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ received: true; applied: boolean }> {
    const secret = process.env.FOCUS_NFE_WEBHOOK_SECRET;
    if (!secret) throw new ServiceUnavailableException('Webhook da Focus NFe não configurado');
    if (!authorization || !sameSecret(authorization, secret)) {
      throw new UnauthorizedException('Aviso não autenticado');
    }

    try {
      // Referência desconhecida ou status que não tratamos: aceito e ignorado (200), para a
      // Focus não reenviar sem fim.
      const applied = await this.issuances.applyWebhook(body);
      return { received: true, applied: applied !== null };
    } catch {
      // A consulta à Focus falhou: o pedido continua em aberto e pode ser consultado depois.
      res.status(HttpStatus.ACCEPTED);
      return { received: true, applied: false };
    }
  }
}
