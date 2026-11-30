import { z } from 'zod';
import { emailField, newPasswordField, personNameField, type MembershipRole } from './auth.js';

/** Dias de validade do link de convite (contados pelo relógio do banco). */
export const INVITE_TTL_DAYS = 7;

export const ROLE_LABELS: Record<MembershipRole, string> = {
  owner: 'Dono',
  seller: 'Vendedor',
};

/** O dono convida pelo e-mail; por enquanto só vendedores. */
export const inviteCreateInputSchema = z.object({ email: emailField });
export type InviteCreateInput = z.infer<typeof inviteCreateInputSchema>;

/** Quem recebeu o link cria a conta; o e-mail vem do convite. */
export const inviteAcceptInputSchema = z.object({
  name: personNameField,
  password: newPasswordField,
});
export type InviteAcceptInput = z.infer<typeof inviteAcceptInputSchema>;

export interface TeamMemberResponse {
  userId: string;
  name: string;
  /** Só o dono vê os e-mails da equipe. */
  email: string | null;
  role: MembershipRole;
  active: boolean;
  joinedAt: string;
}

export interface TeamInviteResponse {
  id: string;
  email: string;
  role: MembershipRole;
  expiresAt: string;
  createdAt: string;
}

export interface TeamResponse {
  members: TeamMemberResponse[];
  /** Convites pendentes (só para o dono; vazio para vendedor). */
  invites: TeamInviteResponse[];
}

/** Resposta da criação: o token só aparece aqui, uma vez, para montar o link. */
export interface InviteCreatedResponse {
  invite: TeamInviteResponse;
  token: string;
}

export type InviteStatus = 'pending' | 'expired' | 'accepted' | 'revoked';

/** O que a página do link mostra antes de criar a conta. */
export interface InvitePreviewResponse {
  storeName: string;
  email: string;
  role: MembershipRole;
  status: InviteStatus;
}
