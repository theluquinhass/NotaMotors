import { PRODUCT_NAME } from '@notamotors/shared';
import type { ReactNode } from 'react';
import { CheckIcon, LogoMark } from './icons';

const HIGHLIGHTS = [
  'Estoque com o custo real de cada veículo',
  'Venda com veículo na troca, sem planilha',
  'Pronto para a nota fiscal da reforma tributária',
];

/** Telas de entrada (login, cadastro, convite, checkout): marca à esquerda, formulário à direita. */
export function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="auth">
      <section className="auth-aside">
        <div className="auth-aside-brand">
          <LogoMark className="logo" width={40} height={40} />
          <span>{PRODUCT_NAME}</span>
        </div>
        <div>
          <p className="auth-aside-title">A gestão da sua loja de veículos, do estoque à nota.</p>
          <ul className="auth-highlights">
            {HIGHLIGHTS.map((h) => (
              <li key={h}>
                <CheckIcon width={18} height={18} />
                {h}
              </li>
            ))}
          </ul>
        </div>
        <p className="auth-aside-foot">Feito para seminovos, concessionárias e lojas de motos.</p>
      </section>

      <div className="auth-panel">
        <div className="auth-card">
          <p className="brand auth-card-brand">
            <LogoMark className="logo" width={28} height={28} />
            {PRODUCT_NAME}
          </p>
          <h1>{title}</h1>
          {children}
        </div>
      </div>
    </main>
  );
}
