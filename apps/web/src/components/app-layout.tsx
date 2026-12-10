import { PRODUCT_NAME, ROLE_LABELS, type MeResponse } from '@notamotors/shared';
import { useEffect, useState, type ComponentType, type ReactNode, type SVGProps } from 'react';
import { NavLink, useLocation } from 'react-router';
import { useLogout } from '../auth/use-logout';
import {
  CarIcon,
  ClockIcon,
  CloseIcon,
  CompanyIcon,
  HomeIcon,
  LogoMark,
  LogoutIcon,
  MenuIcon,
  PeopleIcon,
  ReceiptIcon,
  SalesIcon,
  StockIcon,
  TeamIcon,
} from './icons';

function AccessBanner({ access }: { access: MeResponse['access'] }) {
  if (access.status === 'trial') {
    const days = access.trialDaysLeft;
    return (
      <p className="banner" role="status">
        <ClockIcon width={16} height={16} />
        Teste grátis: {days} {days === 1 ? 'dia restante' : 'dias restantes'}
      </p>
    );
  }
  if (access.status === 'manual') {
    return (
      <p className="banner" role="status">
        Acesso liberado (loja piloto)
      </p>
    );
  }
  return null;
}

interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  end?: boolean;
  /** Só aparece para o dono (dados de custo). */
  ownerOnly?: boolean;
}

const NAV: NavItem[] = [
  { to: '/app', label: 'Início', icon: HomeIcon, end: true },
  { to: '/app/estoque', label: 'Estoque', icon: StockIcon },
  { to: '/app/vendas', label: 'Vendas', icon: SalesIcon },
  { to: '/app/despesas', label: 'Despesas', icon: ReceiptIcon, ownerOnly: true },
  { to: '/app/veiculos', label: 'Veículos', icon: CarIcon },
  { to: '/app/pessoas', label: 'Pessoas', icon: PeopleIcon },
  { to: '/app/empresa', label: 'Empresa', icon: CompanyIcon },
  { to: '/app/equipe', label: 'Equipe', icon: TeamIcon },
];

/** Seção do menu que contém a rota atual (a mais específica), para a barra de topo. */
function currentSection(pathname: string): NavItem | undefined {
  return NAV.filter(({ to, end }) =>
    end ? pathname === to : pathname === to || pathname.startsWith(`${to}/`),
  ).sort((a, b) => b.to.length - a.to.length)[0];
}

/** Iniciais para o avatar: "Maria Teste" → "MT". */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

/**
 * Casca do app logado: menu lateral fixo no computador; no celular, o menu vira uma gaveta
 * aberta pelo botão ☰ e fechada ao navegar, ao tocar fora ou com Esc.
 */
export function AppLayout({ me, children }: { me: MeResponse; children: ReactNode }) {
  const logout = useLogout();
  const location = useLocation();
  // A gaveta lembra em qual página foi aberta: ao navegar, fecha sozinha.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === location.pathname;
  const setOpen = (value: boolean) => setOpenAt(value ? location.pathname : null);
  const section = currentSection(location.pathname);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenAt(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className={`shell${open ? ' menu-open' : ''}`}>
      <aside className="sidebar" id="app-sidebar">
        <div className="sidebar-brand">
          <LogoMark className="logo" />
          <span className="brand">{PRODUCT_NAME}</span>
          <button
            type="button"
            className="icon-button sidebar-close"
            aria-label="Fechar menu"
            onClick={() => setOpen(false)}
          >
            <CloseIcon />
          </button>
        </div>
        <p className="store-name">{me.store.name}</p>

        <nav className="sidebar-nav" aria-label="Principal">
          {NAV.filter((item) => !item.ownerOnly || me.role === 'owner').map(
            ({ to, label, icon: Icon, end }) => (
              <NavLink key={to} to={to} end={end}>
                <Icon />
                <span>{label}</span>
              </NavLink>
            ),
          )}
        </nav>

        <div className="sidebar-user">
          <span className="avatar" aria-hidden="true">
            {initials(me.user.name)}
          </span>
          <span className="sidebar-user-text">
            <span className="user-name">{me.user.name}</span>
            <span className="user-role">{ROLE_LABELS[me.role]}</span>
          </span>
          <button
            type="button"
            className="icon-button"
            onClick={() => logout.mutate()}
            disabled={logout.isPending}
            title="Sair"
          >
            <LogoutIcon />
            <span className="sr-only">Sair</span>
          </button>
        </div>
      </aside>

      <div className="backdrop" aria-hidden="true" onClick={() => setOpen(false)} />

      <div className="shell-main">
        <header className="topbar">
          <button
            type="button"
            className="icon-button menu-toggle"
            aria-label="Abrir menu"
            aria-expanded={open}
            aria-controls="app-sidebar"
            onClick={() => setOpen(true)}
          >
            <MenuIcon />
          </button>
          <span className="topbar-brand">
            <LogoMark className="logo" width={26} height={26} />
            <span className="topbar-brand-name">{PRODUCT_NAME}</span>
          </span>
          <p className="topbar-context">
            <span className="topbar-store">{me.store.name}</span>
            {section && (
              <>
                <span className="topbar-sep" aria-hidden="true">
                  /
                </span>
                <span className="topbar-section">{section.label}</span>
              </>
            )}
          </p>
          <AccessBanner access={me.access} />
        </header>
        <main className="app-main">{children}</main>
      </div>
    </div>
  );
}
