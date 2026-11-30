import { randomBytes } from 'node:crypto';
import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  INVITE_TTL_DAYS,
  type InviteAcceptInput,
  type InviteCreatedResponse,
  type InviteCreateInput,
  type InvitePreviewResponse,
  type InviteStatus,
  type TeamInviteResponse,
  type TeamResponse,
} from '@notamotors/shared';
import argon2 from 'argon2';
import { and, asc, desc, eq, gt, isNull, lte, sql } from 'drizzle-orm';
import type { AuthContext } from '../auth/auth-context.js';
import { requireOwner } from '../auth/require-owner.js';
import { hashToken, SessionService } from '../auth/session.service.js';
import { isUuid } from '../common/uuid.js';
import type { Database } from '../db/client.js';
import { DATABASE } from '../db/database.module.js';
import { isUniqueViolation } from '../db/errors.js';
import { memberships, storeInvites, users } from '../db/schema/index.js';
import { setTenant, withTenant, type Tx } from '../db/tenant.js';

const INVITE_NOT_FOUND = 'Convite não encontrado';
// Marco 1: cada pessoa usa uma loja só (sem tela de troca de loja).
const EMAIL_HAS_ACCOUNT =
  'Este e-mail já tem conta no NotaMotors. Por enquanto cada pessoa usa uma loja só.';

// `type` (e não `interface`) para servir de linha em tx.execute.
type InviteRow = {
  id: string;
  store_id: string;
  store_name: string;
  email: string;
  role: 'owner' | 'seller';
  expired: boolean;
  accepted_at: string | null;
  revoked_at: string | null;
};

function inviteStatus(row: InviteRow): InviteStatus {
  if (row.accepted_at) return 'accepted';
  if (row.revoked_at) return 'revoked';
  if (row.expired) return 'expired';
  return 'pending';
}

const INVITE_UNAVAILABLE: Record<Exclude<InviteStatus, 'pending'>, string> = {
  accepted: 'Este convite já foi usado',
  revoked: 'Este convite foi cancelado pela loja',
  expired: 'Este convite venceu. Peça um novo à loja',
};

function toInviteResponse(row: typeof storeInvites.$inferSelect): TeamInviteResponse {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class TeamService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly sessions: SessionService,
  ) {}

  /** Equipe da loja. O vendedor vê só nomes e papéis (para escolher "quem vendeu"). */
  list(auth: AuthContext): Promise<TeamResponse> {
    const isOwner = auth.role === 'owner';
    return withTenant(this.db, auth, async (tx) => {
      const rows = await tx
        .select({ membership: memberships, user: { name: users.name, email: users.email } })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(eq(memberships.storeId, auth.storeId))
        .orderBy(asc(memberships.createdAt));
      const invites = isOwner
        ? await tx
            .select()
            .from(storeInvites)
            .where(
              and(
                eq(storeInvites.storeId, auth.storeId),
                isNull(storeInvites.acceptedAt),
                isNull(storeInvites.revokedAt),
                gt(storeInvites.expiresAt, sql`now()`),
              ),
            )
            .orderBy(desc(storeInvites.createdAt))
        : [];
      return {
        members: rows
          .filter((r) => isOwner || r.membership.deactivatedAt === null)
          .map(({ membership: m, user }) => ({
            userId: m.userId,
            name: user.name,
            email: isOwner ? user.email : null,
            role: m.role,
            active: m.deactivatedAt === null,
            joinedAt: m.createdAt.toISOString(),
          })),
        invites: invites.map(toInviteResponse),
      };
    });
  }

  /** Cria o convite e devolve o token (uma vez só) para o dono montar o link. */
  async invite(auth: AuthContext, input: InviteCreateInput): Promise<InviteCreatedResponse> {
    requireOwner(auth, 'convidar pessoas para a equipe');
    try {
      return await withTenant(this.db, auth, async (tx) => {
        const [existing] = await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(sql`lower(${users.email})`, input.email))
          .limit(1);
        if (existing) throw new ConflictException(EMAIL_HAS_ACCOUNT);

        // Convite vencido para o mesmo e-mail não deve impedir um novo.
        await tx
          .update(storeInvites)
          .set({ revokedAt: sql`now()` })
          .where(
            and(
              eq(storeInvites.storeId, auth.storeId),
              eq(storeInvites.email, input.email),
              isNull(storeInvites.acceptedAt),
              isNull(storeInvites.revokedAt),
              lte(storeInvites.expiresAt, sql`now()`),
            ),
          );

        const token = randomBytes(32).toString('base64url');
        const [row] = await tx
          .insert(storeInvites)
          .values({
            storeId: auth.storeId,
            email: input.email,
            role: 'seller',
            tokenHash: hashToken(token),
            expiresAt: sql`now() + make_interval(days => ${INVITE_TTL_DAYS})`,
            createdBy: auth.userId,
          })
          .returning();
        return { invite: toInviteResponse(row!), token };
      });
    } catch (error) {
      if (isUniqueViolation(error, 'store_invites_pending_email_uq')) {
        throw new ConflictException('Já existe um convite pendente para este e-mail');
      }
      throw error;
    }
  }

  revokeInvite(auth: AuthContext, inviteId: string): Promise<void> {
    requireOwner(auth, 'cancelar convites');
    if (!isUuid(inviteId)) throw new NotFoundException(INVITE_NOT_FOUND);
    return withTenant(this.db, auth, async (tx) => {
      const [row] = await tx
        .update(storeInvites)
        .set({ revokedAt: sql`now()` })
        .where(
          and(
            eq(storeInvites.storeId, auth.storeId),
            eq(storeInvites.id, inviteId),
            isNull(storeInvites.acceptedAt),
            isNull(storeInvites.revokedAt),
          ),
        )
        .returning({ id: storeInvites.id });
      if (!row) throw new NotFoundException(INVITE_NOT_FOUND);
    });
  }

  /** Remove da equipe: desativa o vínculo (vendas antigas continuam) e encerra as sessões. */
  deactivate(auth: AuthContext, userId: string): Promise<void> {
    requireOwner(auth, 'remover pessoas da equipe');
    if (!isUuid(userId)) throw new NotFoundException('Pessoa não encontrada na equipe');
    if (userId === auth.userId) {
      throw new ConflictException('Você não pode remover a si mesmo da equipe');
    }
    return withTenant(this.db, auth, async (tx) => {
      const [row] = await tx
        .update(memberships)
        .set({ deactivatedAt: sql`now()` })
        .where(
          and(
            eq(memberships.storeId, auth.storeId),
            eq(memberships.userId, userId),
            isNull(memberships.deactivatedAt),
          ),
        )
        .returning({ userId: memberships.userId });
      if (!row) throw new NotFoundException('Pessoa não encontrada na equipe');
      await this.sessions.revokeAllFor(tx, userId, auth.storeId);
    });
  }

  private async findInvite(tx: Tx, token: string): Promise<InviteRow> {
    const { rows } = await tx.execute<InviteRow>(
      sql`select * from app_invite_by_token(${hashToken(token)})`,
    );
    if (!rows[0]) throw new NotFoundException(INVITE_NOT_FOUND);
    return rows[0];
  }

  /** O que o link mostra: loja, e-mail e situação. Rota pública. */
  preview(token: string): Promise<InvitePreviewResponse> {
    return withTenant(this.db, {}, async (tx) => {
      const row = await this.findInvite(tx, token);
      return {
        storeName: row.store_name,
        email: row.email,
        role: row.role,
        status: inviteStatus(row),
      };
    });
  }

  /**
   * Aceita o convite numa transação: cria a conta, o vínculo com a loja e marca o convite
   * como usado. Devolve quem entrou e em qual loja, para a sessão.
   */
  async accept(
    token: string,
    input: InviteAcceptInput,
  ): Promise<{ userId: string; storeId: string }> {
    const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
    try {
      return await withTenant(this.db, {}, async (tx) => {
        const invite = await this.findInvite(tx, token);
        const status = inviteStatus(invite);
        if (status !== 'pending') throw new ConflictException(INVITE_UNAVAILABLE[status]);

        const [user] = await tx
          .insert(users)
          .values({ name: input.name, email: invite.email, passwordHash })
          .returning({ id: users.id });
        await setTenant(tx, { storeId: invite.store_id, userId: user!.id });

        // Só marca se ainda estiver pendente: dois cliques no mesmo link não criam duas contas.
        const [used] = await tx
          .update(storeInvites)
          .set({ acceptedAt: sql`now()`, acceptedUserId: user!.id })
          .where(
            and(
              eq(storeInvites.id, invite.id),
              isNull(storeInvites.acceptedAt),
              isNull(storeInvites.revokedAt),
              gt(storeInvites.expiresAt, sql`now()`),
            ),
          )
          .returning({ id: storeInvites.id });
        if (!used) throw new ConflictException(INVITE_UNAVAILABLE.accepted);

        await tx.insert(memberships).values({
          storeId: invite.store_id,
          userId: user!.id,
          role: invite.role,
          createdBy: user!.id,
        });
        return { userId: user!.id, storeId: invite.store_id };
      });
    } catch (error) {
      if (isUniqueViolation(error, 'users_email_lower_uq')) {
        throw new ConflictException(EMAIL_HAS_ACCOUNT);
      }
      throw error;
    }
  }
}
