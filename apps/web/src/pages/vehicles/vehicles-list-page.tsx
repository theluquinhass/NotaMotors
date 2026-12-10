import type { MeResponse, VehicleListResponse } from '@notamotors/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../../api/client';
import { AppLayout } from '../../components/app-layout';
import { VehicleThumb } from '../../components/vehicle-thumb';
import { vehicleMeta, vehicleTitle } from './vehicle-labels';

export function VehiclesListPage({ me }: { me: MeResponse }) {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? '1') || 1);
  const [term, setTerm] = useState(q);

  const list = useQuery({
    queryKey: ['vehicles', { q, page }],
    queryFn: () =>
      api<VehicleListResponse>(`/vehicles?${new URLSearchParams({ q, page: String(page) })}`),
    placeholderData: keepPreviousData,
  });

  const search = (e: FormEvent) => {
    e.preventDefault();
    setParams(term.trim() ? { q: term.trim() } : {});
  };
  const goTo = (p: number) => setParams({ ...(q ? { q } : {}), page: String(p) });
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;

  return (
    <AppLayout me={me}>
      <div className="page-title">
        <h1>Veículos</h1>
        <Link className="button primary inline" to="/app/veiculos/novo">
          Novo veículo
        </Link>
      </div>
      <p className="lead">Cadastro dos veículos da loja: placa, chassi, RENAVAM, marca e modelo.</p>

      <form className="search" role="search" onSubmit={search}>
        <label htmlFor="vehicles-search" className="sr-only">
          Buscar por placa, chassi, RENAVAM, marca ou modelo
        </label>
        <input
          id="vehicles-search"
          type="search"
          placeholder="Buscar por placa, chassi, RENAVAM, marca ou modelo"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
        <button type="submit" className="button">
          Buscar
        </button>
      </form>

      {list.isPending ? <p role="status">Carregando…</p> : null}
      {list.isError ? <p className="form-error">Não foi possível carregar a lista.</p> : null}
      {list.data && list.data.items.length === 0 ? (
        <p className="empty">
          {q ? `Nenhum veículo encontrado para “${q}”.` : 'Nenhum veículo cadastrado ainda.'}
        </p>
      ) : null}

      {list.data && list.data.items.length > 0 ? (
        <>
          <ul className="list" aria-label="Veículos">
            {list.data.items.map((v) => (
              <li key={v.id}>
                <Link className="with-thumb" to={`/app/veiculos/${v.id}`}>
                  <VehicleThumb category={v.category} />
                  <span className="list-body">
                    <span className="list-title">{vehicleTitle(v)}</span>
                    <span className="list-meta">{vehicleMeta(v)}</span>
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
                onClick={() => goTo(page - 1)}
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
                onClick={() => goTo(page + 1)}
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
