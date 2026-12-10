import {
  formatBrl,
  formatPlate,
  SALE_FILTERS,
  type MeResponse,
  type SaleFilter,
  type SaleListResponse,
} from '@notamotors/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../../api/client';
import { useListTotals } from '../../api/use-list-totals';
import { AppLayout } from '../../components/app-layout';
import { VehicleThumb } from '../../components/vehicle-thumb';
import { formatDate } from '../../format';
import { vehicleTitle } from '../vehicles/vehicle-labels';
import { SaleStatusBadge } from './sale-status-badge';

const FILTER_LABELS: Record<SaleFilter, string> = {
  open: 'Em aberto',
  draft: 'Rascunhos',
  confirmed: 'Confirmadas',
  cancelled: 'Canceladas',
  all: 'Todas',
};

const isFilter = (v: string | null): v is SaleFilter =>
  (SALE_FILTERS as readonly string[]).includes(v ?? '');

export function SalesListPage({ me }: { me: MeResponse }) {
  const [params, setParams] = useSearchParams();
  const statusParam = params.get('status');
  const status: SaleFilter = isFilter(statusParam) ? statusParam : 'open';
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? '1') || 1);
  const [term, setTerm] = useState(q);

  const list = useQuery({
    queryKey: ['sales', { status, q, page }],
    queryFn: () =>
      api<SaleListResponse>(`/sales?${new URLSearchParams({ status, q, page: String(page) })}`),
    placeholderData: keepPreviousData,
  });
  const totals = useListTotals('sales', SALE_FILTERS);

  const withParams = (next: { status?: SaleFilter; q?: string; page?: number }) => {
    const merged = { status, q, page: 1, ...next };
    const out: Record<string, string> = {};
    if (merged.status !== 'open') out.status = merged.status;
    if (merged.q) out.q = merged.q;
    if (merged.page > 1) out.page = String(merged.page);
    return out;
  };
  const search = (e: FormEvent) => {
    e.preventDefault();
    setParams(withParams({ q: term.trim() }));
  };
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;

  return (
    <AppLayout me={me}>
      <div className="page-title">
        <h1>Vendas</h1>
        <Link className="button primary inline" to="/app/vendas/nova">
          Nova venda
        </Link>
      </div>

      <nav className="filters" aria-label="Situação">
        {SALE_FILTERS.map((f) => (
          <Link
            key={f}
            to={{ search: new URLSearchParams(withParams({ status: f })).toString() }}
            aria-current={f === status ? 'page' : undefined}
          >
            {FILTER_LABELS[f]}
            {totals[f] !== undefined ? (
              <span className="filter-count" aria-hidden="true">
                {totals[f]}
              </span>
            ) : null}
          </Link>
        ))}
      </nav>

      <form className="search" role="search" onSubmit={search}>
        <label htmlFor="sales-search" className="sr-only">
          Buscar por veículo ou comprador
        </label>
        <input
          id="sales-search"
          type="search"
          placeholder="Buscar por veículo ou comprador"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
        <button type="submit" className="button">
          Buscar
        </button>
      </form>

      {list.isPending ? <p role="status">Carregando…</p> : null}
      {list.isError ? <p className="form-error">Não foi possível carregar as vendas.</p> : null}
      {list.data && list.data.items.length === 0 ? (
        <p className="empty">
          {q ? `Nenhuma venda encontrada para “${q}”.` : 'Nenhuma venda aqui ainda.'}
        </p>
      ) : null}

      {list.data && list.data.items.length > 0 ? (
        <>
          <ul className="list" aria-label="Vendas">
            {list.data.items.map((s) => (
              <li key={s.id}>
                <Link className="with-thumb" to={`/app/vendas/${s.id}`}>
                  <VehicleThumb category={s.vehicle.category} />
                  <span className="list-body">
                    <span className="list-row">
                      <span className="list-title">{vehicleTitle(s.vehicle)}</span>
                      <SaleStatusBadge status={s.status} />
                    </span>
                    <span className="list-row">
                      <span className="list-meta">
                        {[
                          s.vehicle.plate ? formatPlate(s.vehicle.plate) : 'Sem placa',
                          s.buyer.name,
                          formatDate(s.soldOn),
                        ].join(' · ')}
                      </span>
                      <span className="price">{formatBrl(s.price)}</span>
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {pages > 1 ? (
            <nav className="pagination" aria-label="Páginas">
              <button
                type="button"
                className="button"
                disabled={page <= 1}
                onClick={() => setParams(withParams({ page: page - 1 }))}
              >
                Anterior
              </button>
              <span>
                Página {page} de {pages}
              </span>
              <button
                type="button"
                className="button"
                disabled={page >= pages}
                onClick={() => setParams(withParams({ page: page + 1 }))}
              >
                Próxima
              </button>
            </nav>
          ) : null}
        </>
      ) : null}
    </AppLayout>
  );
}
