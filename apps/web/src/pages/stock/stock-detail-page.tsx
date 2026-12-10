import {
  formatBrl,
  formatPlate,
  INVOICE_ISSUER_LABELS,
  SELLER_FISCAL_TYPE_LABELS,
  STOCK_STATUS_LABELS,
  VEHICLE_CATEGORY_LABELS,
  VEHICLE_FUEL_LABELS,
  type MeResponse,
  type StockEntryDetailResponse,
  type StockReserveInput,
} from '@notamotors/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { api, ApiError } from '../../api/client';
import { AppLayout } from '../../components/app-layout';
import { formatDate, formatDateTime, formatKm, formatNfeKey } from '../../format';
import { vehicleTitle } from '../vehicles/vehicle-labels';
import { CostsSection } from './costs-section';
import { RenaveSection } from './renave-section';
import { ReserveForm } from './reserve-form';
import { StatusBadge } from './status-badge';

/** `wide`: no celular ocupa a linha toda (valor longo sem espaço, como o chassi). */
function Detail({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={wide ? 'wide' : undefined}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

const ACQUISITION_KIND_LABELS = { purchase: 'Compra', trade_in: 'Recebido na troca' } as const;

export function StockDetailPage({ me }: { me: MeResponse }) {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const [reserving, setReserving] = useState(false);

  const entry = useQuery({
    queryKey: ['stock', id],
    queryFn: () => api<StockEntryDetailResponse>(`/stock/${id}`),
  });

  const saved = (data: StockEntryDetailResponse) => {
    queryClient.setQueryData(['stock', id], data);
    // As listas mudam; o detalhe já veio atualizado na resposta.
    void queryClient.invalidateQueries({
      queryKey: ['stock'],
      predicate: (q) => q.queryKey[1] !== id,
    });
  };

  const reserve = async (input: StockReserveInput) => {
    const data = await api<StockEntryDetailResponse>(`/stock/${id}/reserve`, {
      method: 'POST',
      body: input,
    });
    saved(data);
    setReserving(false);
  };

  const release = useMutation({
    mutationFn: () =>
      api<StockEntryDetailResponse>(`/stock/${id}/release`, { method: 'POST', body: {} }),
    onSuccess: saved,
  });

  if (entry.error instanceof ApiError && entry.error.status === 404) {
    return (
      <AppLayout me={me}>
        <h1>Veículo não encontrado no estoque</h1>
        <Link to="/app/estoque">Voltar para o estoque</Link>
      </AppLayout>
    );
  }

  const e = entry.data;
  return (
    <AppLayout me={me}>
      <p className="breadcrumb">
        <Link to="/app/estoque">Estoque</Link>
      </p>
      {!e ? (
        entry.isError ? (
          <p className="form-error">Não foi possível carregar o veículo.</p>
        ) : (
          <p role="status">Carregando…</p>
        )
      ) : (
        <div className="stack">
          <div className="page-title">
            <h1>{vehicleTitle(e.vehicle)}</h1>
            <StatusBadge status={e.status} />
          </div>

          <section className="card" aria-labelledby="situation-title">
            <h2 id="situation-title">Situação</h2>
            {e.status === 'reserved' && e.reservedParty ? (
              <p>
                Reservado para <strong>{e.reservedParty.name}</strong>
                {e.reservedUntil ? ` até ${formatDate(e.reservedUntil)}` : ''}.
              </p>
            ) : (
              <p>{STOCK_STATUS_LABELS[e.status]}.</p>
            )}
            {e.status !== 'sold' && !reserving ? (
              <div className="section-actions">
                <Link className="button primary inline" to={`/app/vendas/nova?entrada=${e.id}`}>
                  Vender
                </Link>
                {e.status === 'available' ? (
                  <button type="button" className="button" onClick={() => setReserving(true)}>
                    Reservar
                  </button>
                ) : null}
              </div>
            ) : null}
            {e.status === 'available' && reserving ? (
              <ReserveForm onReserve={reserve} onCancel={() => setReserving(false)} />
            ) : null}
            {e.status === 'reserved' ? (
              <div className="section-actions">
                <button
                  type="button"
                  className="button"
                  disabled={release.isPending}
                  onClick={() => release.mutate()}
                >
                  {release.isPending ? 'Liberando…' : 'Liberar reserva'}
                </button>
              </div>
            ) : null}
            {release.error ? (
              <p className="form-error" role="alert">
                {release.error.message}
              </p>
            ) : null}
          </section>

          <section className="card" aria-labelledby="vehicle-title">
            <h2 id="vehicle-title">Veículo</h2>
            <dl className="details">
              <Detail label="Tipo">{VEHICLE_CATEGORY_LABELS[e.vehicle.category]}</Detail>
              <Detail label="Ano">
                {e.vehicle.manufactureYear}/{e.vehicle.modelYear}
              </Detail>
              <Detail label="Placa">
                {e.vehicle.plate ? formatPlate(e.vehicle.plate) : 'Sem placa'}
              </Detail>
              <Detail label="Chassi" wide>
                {e.vehicle.chassis}
              </Detail>
              <Detail label="RENAVAM">{e.vehicle.renavam ?? 'Não informado'}</Detail>
              <Detail label="Cor">{e.vehicle.color ?? 'Não informada'}</Detail>
              <Detail label="Combustível">
                {e.vehicle.fuel ? VEHICLE_FUEL_LABELS[e.vehicle.fuel] : 'Não informado'}
              </Detail>
              <Detail label="Entrada no estoque">{formatDate(e.entryDate)}</Detail>
              <Detail label="Quilometragem na entrada">{formatKm(e.entryKm)}</Detail>
              <Detail label="Preço anunciado">
                {e.askingPrice !== null ? formatBrl(e.askingPrice) : 'Não definido'}
              </Detail>
            </dl>
            <div className="section-actions">
              <Link to={`/app/veiculos/${e.vehicle.id}`}>Editar cadastro do veículo</Link>
            </div>
          </section>

          {e.acquisition ? (
            <section className="card" aria-labelledby="acquisition-title">
              <h2 id="acquisition-title">{ACQUISITION_KIND_LABELS[e.acquisition.kind]}</h2>
              <dl className="details">
                <Detail label="Vendedor">
                  <Link to={`/app/pessoas/${e.acquisition.seller.id}`}>
                    {e.acquisition.seller.name}
                  </Link>
                </Detail>
                <Detail label="Tipo do vendedor na data">
                  {SELLER_FISCAL_TYPE_LABELS[e.acquisition.sellerFiscalType]}
                </Detail>
                <Detail label="Data da compra">{formatDate(e.acquisition.acquiredOn)}</Detail>
                {e.acquisition.amount !== null ? (
                  <Detail label="Valor da compra">{formatBrl(e.acquisition.amount)}</Detail>
                ) : null}
                <Detail label="Nota de entrada">
                  {e.acquisition.invoiceKey
                    ? formatNfeKey(e.acquisition.invoiceKey)
                    : e.acquisition.invoiceNumber
                      ? `Nº ${e.acquisition.invoiceNumber}${e.acquisition.invoiceSeries ? `, série ${e.acquisition.invoiceSeries}` : ''}`
                      : 'Não informada'}
                </Detail>
                {e.acquisition.invoiceIssuer ? (
                  <Detail label="Emitente">
                    {INVOICE_ISSUER_LABELS[e.acquisition.invoiceIssuer]}
                  </Detail>
                ) : null}
                <Detail label="Crédito presumido (IBS/CBS)">
                  Não calculado: aguarda regra validada por contador
                </Detail>
              </dl>
              {e.acquisition.notes ? <p>{e.acquisition.notes}</p> : null}
            </section>
          ) : null}

          <RenaveSection entry={e} canEdit={me.role === 'owner'} onSaved={saved} />

          {/* Custos, custo total e margem: só o dono vê (o servidor nem envia ao vendedor). */}
          {me.role === 'owner' ? <CostsSection entry={e} onSaved={saved} /> : null}

          <section className="card" aria-labelledby="history-title">
            <h2 id="history-title">Histórico</h2>
            <ol className="history">
              {e.events.map((ev) => (
                <li key={ev.id}>
                  <span className="list-title">
                    {ev.fromStatus
                      ? `${STOCK_STATUS_LABELS[ev.fromStatus]} → ${STOCK_STATUS_LABELS[ev.toStatus]}`
                      : `Entrou como ${STOCK_STATUS_LABELS[ev.toStatus].toLowerCase()}`}
                  </span>
                  <span className="list-meta">
                    {formatDateTime(ev.occurredAt)}
                    {ev.note ? ` · ${ev.note}` : ''}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
    </AppLayout>
  );
}
