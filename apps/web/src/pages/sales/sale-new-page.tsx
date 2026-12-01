import {
  formatBrlInput,
  formatPlate,
  type MeResponse,
  type SaleCreateInput,
  type SaleResponse,
  type StockEntryDetailResponse,
} from '@notamotors/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { api } from '../../api/client';
import { AppLayout } from '../../components/app-layout';
import { SearchPicker } from '../../components/search-picker';
import { searchStockEntries } from '../stock/pickers';
import { vehicleTitle } from '../vehicles/vehicle-labels';
import { SaleForm } from './sale-form';
import { emptySaleForm } from './sale-form-values';

/** Nova venda. O veículo vem do estoque (`?entrada=<id>`) ou é escolhido aqui. */
export function SaleNewPage({ me }: { me: MeResponse }) {
  const [params, setParams] = useSearchParams();
  const entryId = params.get('entrada') ?? '';
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const entry = useQuery({
    queryKey: ['stock', entryId],
    queryFn: () => api<StockEntryDetailResponse>(`/stock/${entryId}`),
    enabled: !!entryId,
  });

  const create = async (input: SaleCreateInput) => {
    const sale = await api<SaleResponse>('/sales', { method: 'POST', body: input });
    queryClient.setQueryData(['sales', sale.id], sale);
    void queryClient.invalidateQueries({ queryKey: ['sales'] });
    void queryClient.invalidateQueries({ queryKey: ['vehicles'] });
    await navigate(`/app/vendas/${sale.id}`);
  };

  const e = entry.data;
  return (
    <AppLayout me={me}>
      <p className="breadcrumb">
        <Link to="/app/vendas">Vendas</Link>
      </p>
      <h1>Nova venda</h1>

      {!entryId ? (
        <section className="card">
          <SearchPicker
            label="Veículo do estoque"
            placeholder="Buscar por placa, chassi, marca ou modelo"
            queryKey="stock"
            search={searchStockEntries}
            value={null}
            onChange={(o) => {
              if (o) setParams({ entrada: o.id });
            }}
          />
        </section>
      ) : entry.isPending ? (
        <p role="status">Carregando…</p>
      ) : !e ? (
        <p className="form-error">Veículo não encontrado no estoque.</p>
      ) : e.status === 'sold' ? (
        <p className="notice">Este veículo já foi vendido.</p>
      ) : (
        <>
          <section className="card picker-selected" aria-label="Veículo vendido">
            <div>
              <span className="list-title">{vehicleTitle(e.vehicle)}</span>
              <span className="list-meta">
                {e.vehicle.manufactureYear}/{e.vehicle.modelYear}
                {e.vehicle.plate ? ` · ${formatPlate(e.vehicle.plate)}` : ''}
              </span>
            </div>
            <button type="button" className="button" onClick={() => setParams({})}>
              Trocar
            </button>
          </section>
          <SaleForm
            key={e.id}
            defaultValues={{
              ...emptySaleForm(e.id),
              price: e.askingPrice !== null ? formatBrlInput(e.askingPrice) : '',
            }}
            buyer={null}
            entry={e}
            currentUser={me.user}
            submitLabel="Salvar rascunho"
            onSubmit={create}
          />
        </>
      )}
    </AppLayout>
  );
}
