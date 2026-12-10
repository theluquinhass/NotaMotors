import {
  formatBrl,
  formatPlate,
  STOCK_FILTERS,
  type MeResponse,
  type StockFilter,
  type StockListResponse,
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
import { StatusBadge } from './status-badge';

const FILTER_LABELS: Record<StockFilter, string> = {
  open: 'Em estoque',
  available: 'Disponíveis',
  reserved: 'Reservados',
  sold: 'Vendidos',
  all: 'Todos',
};

const EMPTY_MESSAGES: Record<StockFilter, string> = {
  open: 'Nenhum veículo em estoque. Dê entrada no primeiro pela compra.',
  available: 'Nenhum veículo disponível.',
  reserved: 'Nenhum veículo reservado.',
  sold: 'Nenhum veículo vendido ainda.',
  all: 'Nenhum veículo passou pelo estoque ainda.',
};

const isFilter = (v: string | null): v is StockFilter =>
  (STOCK_FILTERS as readonly string[]).includes(v ?? '');

export function StockListPage({ me }: { me: MeResponse }) {
  const [params, setParams] = useSearchParams();
  const statusParam = params.get('status');
  const status: StockFilter = isFilter(statusParam) ? statusParam : 'open';
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? '1') || 1);
  const [term, setTerm] = useState(q);

  const list = useQuery({
    queryKey: ['stock', { status, q, page }],
    queryFn: () =>
      api<StockListResponse>(`/stock?${new URLSearchParams({ status, q, page: String(page) })}`),
    placeholderData: keepPreviousData,
  });
  const totals = useListTotals('stock', STOCK_FILTERS);

  const withParams = (next: { status?: StockFilter; q?: string; page?: number }) => {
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
        <h1>Estoque</h1>
        {me.role === 'owner' ? (
          <Link className="button primary inline" to="/app/estoque/entrada">
            Entrada por compra
          </Link>
        ) : null}
      </div>

      <nav className="filters" aria-label="Situação">
        {STOCK_FILTERS.map((f) => (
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
        <label htmlFor="stock-search" className="sr-only">
          Buscar por placa, chassi, marca ou modelo
        </label>
        <input
          id="stock-search"
          type="search"
          placeholder="Buscar por placa, chassi, marca ou modelo"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
        <button type="submit" className="button">
          Buscar
        </button>
      </form>

      {list.isPending ? <p role="status">Carregando…</p> : null}
      {list.isError ? <p className="form-error">Não foi possível carregar o estoque.</p> : null}
      {list.data && list.data.items.length === 0 ? (
        <p className="empty">
          {q ? `Nenhum veículo encontrado para “${q}”.` : EMPTY_MESSAGES[status]}
        </p>
      ) : null}

      {list.data && list.data.items.length > 0 ? (
        <>
          <ul className="list" aria-label="Veículos no estoque">
            {list.data.items.map((e) => (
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
                          e.reservedParty ? `Reservado para ${e.reservedParty.name}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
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
