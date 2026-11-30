import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import {
  inviteAcceptInputSchema,
  inviteCreateInputSchema,
  type InviteAcceptInput,
  type InviteCreatedResponse,
  type InviteCreateInput,
  type InvitePreviewResponse,
  type TeamResponse,
} from '@notamotors/shared';
import type { Response } from 'express';
import type { AuthContext } from '../auth/auth-context.js';
import { setSessionCookie } from '../auth/cookies.js';
import { CurrentAuth } from '../auth/current-auth.decorator.js';
import { Public } from '../auth/public.decorator.js';
import { SessionService } from '../auth/session.service.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { TeamService } from './team.service.js';

/** Equipe da loja. Convidar, cancelar convite e remover: só o dono. */
@Controller('team')
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @Get()
  list(@CurrentAuth() auth: AuthContext): Promise<TeamResponse> {
    return this.team.list(auth);
  }

  @Post('invites')
  @HttpCode(HttpStatus.CREATED)
  invite(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(inviteCreateInputSchema)) body: InviteCreateInput,
  ): Promise<InviteCreatedResponse> {
    return this.team.invite(auth, body);
  }

  @Delete('invites/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  revokeInvite(@CurrentAuth() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.team.revokeInvite(auth, id);
  }

  @Post('members/:userId/deactivate')
  @HttpCode(HttpStatus.NO_CONTENT)
  deactivate(@CurrentAuth() auth: AuthContext, @Param('userId') userId: string): Promise<void> {
    return this.team.deactivate(auth, userId);
  }
}

/** Link do convite: rotas públicas (quem recebe ainda não tem conta). */
@Controller('invites')
export class InvitesController {
  constructor(
    private readonly team: TeamService,
    private readonly sessions: SessionService,
  ) {}

  @Public()
  @Get(':token')
  preview(@Param('token') token: string): Promise<InvitePreviewResponse> {
    return this.team.preview(token);
  }

  /** Cria a conta pelo convite e já entra logado. */
  @Public()
  @Post(':token/accept')
  @HttpCode(HttpStatus.CREATED)
  async accept(
    @Param('token') token: string,
    @Body(new ZodValidationPipe(inviteAcceptInputSchema)) body: InviteAcceptInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ userId: string; storeId: string }> {
    const result = await this.team.accept(token, body);
    const session = await this.sessions.create(result.userId, result.storeId);
    setSessionCookie(res, session.token, session.expiresAt);
    return result;
  }
}
