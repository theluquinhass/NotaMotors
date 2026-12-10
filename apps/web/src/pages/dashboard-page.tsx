import {
  formatBrl,
  formatPlate,
  type CurrentStoreResponse,
  type MeResponse,
  type SaleListResponse,
  type StockListResponse,
} from '@notamotors/shared';
import { useQuery } from '@tanstack/react-query';
import type { ComponentType, SVGProps } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import { AppLayout } from '../components/app-layout';
import { VehicleThumb } from '../components/vehicle-thumb';
import { ClockIcon, PlusIcon, SalesIcon, StockIcon } from '../components/icons';
import { formatDate } from '../format';
import { FinancialSection } from './dashboard/financial-section';
import { StatusBadge } from './stock/status-badge';
import { vehicleTitle } from './vehicles/vehicle-labels';

/** Total de uma lista (a API devolve o total junto com a primeira página). */
function useTotal<T extends { total: number }>(key: string, path: string) {
  return useQuery({ queryKey: ['dashboard', key], queryFn: () => api<T>(path) });
}

function Stat({
  to,
  label,
  value,
  icon: Icon,
  tone,
}: {
  to: string;
  label: string;
  value: number | undefined;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  tone: 'blue' | 'green' | 'amber' | 'slate';
}) {
  return (
    <Link className="stat" to={to}>
      <span className={`stat-icon ${tone}`}>
        <Icon />
      </span>
      <span className="stat-value">{value ?? '—'}</span>
      <span className="stat-label">{label}</span>
    </Link>
  );
}

export function DashboardPage({ me }: { me: MeResponse }) {
  const store = useQuery({
    queryKey: ['stores', 'current'],
    queryFn: () => api<CurrentStoreResponse>('/stores/current'),
  });
  const inStock = useTotal<StockListResponse>('stock-open', '/stock?status=open&q=&page=1');
  const reserved = useTotal<StockListResponse>(
    'stock-reserved',
    '/stock?status=reserved&q=&page=1',
  );
  const drafts = useTotal<SaleListResponse>('sales-draft', '/sales?status=draft&q=&page=1');
  const confirmed = useTotal<SaleListResponse>(
    'sales-confirmed',
    '/sales?status=confirmed&q=&page=1',
  );
  const isOwner = me.role === 'owner';
  const recent = inStock.data?.items.slice(0, 5) ?? [];

  return (
    <AppLayout me={me}>
      <div className="dashboard-head">
        <div>
          <h1>Olá, {me.user.name.split(' ')[0]}</h1>
          <p>Resumo do estoque e das vendas da loja.</p>
        </div>
        <div className="quick-actions">
          {isOwner ? (
            <Link className="button primary inline" to="/app/estoque/entrada">
              <PlusIcon width={18} height={18} />
              Entrada por compra
            </Link>
          ) : null}
          <Link className="button" to="/app/vendas/nova">
            <SalesIcon width={18} height={18} />
            Nova venda
          </Link>
        </div>
      </div>

      {store.data?.fiscalStatus === 'incomplete' && isOwner ? (
        <p className="notice dashboard-notice">
          Estoque e vendas já estão liberados. Para emitir nota fiscal, a loja vai precisar de CNPJ,
          inscrição estadual e certificado digital.{' '}
          <Link to="/app/empresa">Preencher os dados da empresa</Link>
        </p>
      ) : null}

      <section className="stats" aria-label="Resumo">
        <Stat
          to="/app/estoque"
          label="Veículos em estoque"
          value={inStock.data?.total}
          icon={StockIcon}
          tone="blue"
        />
        <Stat
          to="/app/estoque?status=reserved"
          label="Reservados"
          value={reserved.data?.total}
          icon={ClockIcon}
          tone="amber"
        />
        <Stat
          to="/app/vendas?status=draft"
          label="Vendas em rascunho"
          value={drafts.data?.total}
          icon={SalesIcon}
          tone="slate"
        />
        <Stat
          to="/app/vendas?status=confirmed"
          label="Vendas confirmadas"
          value={confirmed.data?.total}
          icon={SalesIcon}
          tone="green"
        />
      </section>

      {/* Valores (compra, custo, lucro): só o dono vê; o servidor também recusa o vendedor. */}
      {isOwner ? <FinancialSection /> : null}

      <section aria-labelledby="recent-title">
        <div className="section-head">
          <h2 id="recent-title">Em estoque agora</h2>
          <Link to="/app/estoque">Ver estoque completo</Link>
        </div>
        {inStock.isPending ? <p role="status">Carregando…</p> : null}
        {inStock.data && recent.length === 0 ? (
          <p className="empty">
            Nenhum veículo em estoque ainda.
            {isOwner ? ' Comece pela entrada por compra.' : ''}
          </p>
        ) : null}
        {recent.length > 0 ? (
          <ul className="list" aria-label="Veículos em estoque">
            {recent.map((e) => (
              <li key={e.id}>
                <Link className="with-thumb" to={`/app/estoque/${e.id}`}>
                  <VehicleThumb category={e.vehicle.category} />
                  <span className="list-body">
                    <span className="list-row">
                      <span className="list-title">{vehicleTitle(e.vehicle)}</span>
                      <StatusBadge status={e.status} />
                    </span>
                    <span className="list-row">
                      <span className="list-meta">
                        {[
                          `${e.vehicle.manufactureYear}/${e.vehicle.modelYear}`,
                          e.vehicle.plate ? formatPlate(e.vehicle.plate) : 'Sem placa',
                          `Entrada em ${formatDate(e.entryDate)}`,
                        ].join(' · ')}
                      </span>
                      {e.askingPrice !== null ? (
                        <span className="price">{formatBrl(e.askingPrice)}</span>
                      ) : (
                        <span className="price muted">Sem preço</span>
                      )}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </AppLayout>
  );
}
