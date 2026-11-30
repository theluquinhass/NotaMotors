import { describe, expect, it } from 'vitest';
import { inviteAcceptInputSchema, inviteCreateInputSchema } from './team.js';

describe('team schemas', () => {
  it('normalizes the invited e-mail', () => {
    expect(inviteCreateInputSchema.parse({ email: ' Vendedor@Exemplo.TEST ' })).toEqual({
      email: 'vendedor@exemplo.test',
    });
    expect(inviteCreateInputSchema.safeParse({ email: 'x' }).error?.issues[0]?.message).toBe(
      'E-mail inválido',
    );
  });

  it('accepting requires a name and a strong enough password', () => {
    const issues = inviteAcceptInputSchema.safeParse({ name: '', password: '123' }).error?.issues;
    // A tela mostra a primeira mensagem de cada campo.
    const first = (field: string) => issues?.find((i) => i.path[0] === field)?.message;
    expect(first('name')).toBe('Informe seu nome');
    expect(first('password')).toBe('A senha precisa ter pelo menos 8 caracteres');
  });
});
