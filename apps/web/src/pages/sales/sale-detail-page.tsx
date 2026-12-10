import {
  formatBrl,
  PAYMENT_METHOD_LABELS,
  type MeResponse,
  type SaleCancelInput,
  type SaleCreateInput,
  type SaleInvoiceInput,
  type SaleResponse,
} from '@notamotors/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { api, ApiError } from '../../api/client';
import { AppLayout } from '../../components/app-layout';
import { formatDate, formatDateTime, formatKm, formatNfeKey } from '../../format';
import { vehicleTitle } from '../vehicles/vehicle-labels';
import { CancelForm, InvoiceForm } from './sale-actions';
import { SaleForm } from './sale-form';
import { saleToForm } from './sale-form-values';
import { hasActiveIssuance, SaleIssuanceSection, useSaleIssuance } from './sale-issuance-section';
import { SaleStatusBadge } from './sale-status-badge';

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

type Panel = 'none' | 'edit' | 'cancel';

export function SaleDetailPage({ me }: { me: MeResponse }) {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const [panel, setPanel] = useState<Panel>('none');

  const sale = useQuery({
    queryKey: ['sales', id],
    queryFn: () => api<SaleResponse>(`/sales/${id}`),
  });
  // Antes de qualquer return: a ordem dos hooks não pode mudar entre renderizações.
  const issuance = useSaleIssuance(id, sale.data?.status === 'confirmed');
  const activeIssuance = hasActiveIssuance(issuance.data?.issuance);

  const saved = (data: SaleResponse) => {
    queryClient.setQueryData(['sales', id], data);
    // Listas de vendas e o estoque mudam (status do veículo, troca que entrou).
    void queryClient.invalidateQueries({
      queryKey: ['sales'],
      predicate: (q) => q.queryKey[1] !== id,
    });
    void queryClient.invalidateQueries({ queryKey: ['stock'] });
    void queryClient.invalidateQueries({ queryKey: ['vehicles'] });
    setPanel('none');
  };

  const post = (path: string, body?: unknown) =>
    api<SaleResponse>(`/sales/${id}${path}`, { method: 'POST', body: body ?? {} }).then(saved);

  const confirm = useMutation({ mutationFn: () => post('/confirm') });
  const update = (input: SaleCreateInput) => {
    // O veículo não muda na edição: o corpo vai sem stockEntryId.
    const body = {
      buyerPartyId: input.buyerPartyId,
      salespersonUserId: input.salespersonUserId,
      soldOn: input.soldOn,
      price: input.price,
      payments: input.payments,
      notes: input.notes,
    };
    return api<SaleResponse>(`/sales/${id}`, { method: 'PUT', body }).then(saved);
  };
  const cancel = (input: SaleCancelInput) => post('/cancel', input);
  const setInvoice = (input: SaleInvoiceInput) =>
    api<SaleResponse>(`/sales/${id}/invoice`, { method: 'PUT', body: input }).then((data) =>
      queryClient.setQueryData(['sales', id], data),
    );

  if (sale.error instanceof ApiError && sale.error.status === 404) {
    return (
      <AppLayout me={me}>
        <h1>Venda não encontrada</h1>
        <Link to="/app/vendas">Voltar para as vendas</Link>
      </AppLayout>
    );
  }

  const s = sale.data;
  if (!s) {
    return (
      <AppLayout me={me}>
        {sale.isError ? (
          <p className="form-error">Não foi possível carregar a venda.</p>
        ) : (
          <p role="status">Carregando…</p>
        )}
      </AppLayout>
    );
  }

  // Custo e margem só chegam para o dono.
  const totalCost = s.stockEntry.totalCost;
  const margin = totalCost !== null ? s.price - totalCost : null;
  const isOwner = me.role === 'owner';

  return (
    <AppLayout me={me}>
      <p className="breadcrumb">
        <Link to="/app/vendas">Vendas</Link>
      </p>
      <div className="stack">
        <div className="page-title">
          <h1>{vehicleTitle(s.vehicle)}</h1>
          <SaleStatusBadge status={s.status} />
        </div>

        {s.status === 'draft' && panel === 'edit' ? (
          <SaleForm
            defaultValues={saleToForm(s, me.user.id)}
            buyer={{ id: s.buyer.id, title: s.buyer.name }}
            entry={s.stockEntry}
            currentUser={me.user}
            submitLabel="Salvar rascunho"
            onSubmit={update}
            onCancel={() => setPanel('none')}
          />
        ) : (
          <>
            <section className="card" aria-labelledby="sale-title">
              <h2 id="sale-title">Venda</h2>
              <dl className="details">
                <Detail label="Veículo">
                  <Link to={`/app/estoque/${s.stockEntry.id}`}>{vehicleTitle(s.vehicle)}</Link>
                </Detail>
                <Detail label="Comprador">
                  <Link to={`/app/pessoas/${s.buyer.id}`}>{s.buyer.name}</Link>
                </Detail>
                <Detail label="Vendido por">{s.salesperson.name}</Detail>
                <Detail label="Data">{formatDate(s.soldOn)}</Detail>
                <Detail label="Preço">{formatBrl(s.price)}</Detail>
                {totalCost !== null && margin !== null ? (
                  <>
                    <Detail label="Custo total do veículo">{formatBrl(totalCost)}</Detail>
                    <Detail label="Margem">
                      <span className={margin < 0 ? 'negative' : undefined}>
                        {formatBrl(margin)}
                      </span>
                    </Detail>
                  </>
                ) : null}
                {s.confirmedAt ? (
                  <Detail label="Confirmada em">{formatDateTime(s.confirmedAt)}</Detail>
                ) : null}
                {s.cancelledAt ? (
                  <Detail label="Cancelada em">{formatDateTime(s.cancelledAt)}</Detail>
                ) : null}
              </dl>
              {s.cancelReason ? <p>Motivo do cancelamento: {s.cancelReason}</p> : null}
              {s.notes ? <p>{s.notes}</p> : null}
            </section>

            <section className="card" aria-labelledby="payments-title">
              <h2 id="payments-title">Pagamento</h2>
              <ul className="costs" aria-label="Pagamentos">
                {s.payments.map((p) => (
                  <li key={p.id}>
                    <div className="list-row">
                      <span className="list-title">{PAYMENT_METHOD_LABELS[p.method]}</span>
                      <span className="price">{formatBrl(p.amount)}</span>
                    </div>
                    {p.tradeIn ? (
                      <span className="list-meta">
                        {vehicleTitle(p.tradeIn.vehicle)} · {formatKm(p.tradeIn.km)}
                        {p.tradeIn.stockEntryId ? (
                          <>
                            {' · '}
                            <Link to={`/app/estoque/${p.tradeIn.stockEntryId}`}>
                              Ver no estoque
                            </Link>
                          </>
                        ) : (
                          ' · entra no estoque ao confirmar'
                        )}
                      </span>
                    ) : null}
                    {p.notes ? <span className="list-meta">{p.notes}</span> : null}
                  </li>
                ))}
              </ul>
              <dl className="totals">
                <div className="total">
                  <dt>Soma dos pagamentos</dt>
                  <dd>{formatBrl(s.paymentsTotal)}</dd>
                </div>
              </dl>
              {s.status === 'draft' && s.paymentsTotal !== s.price ? (
                <p className="notice" role="status">
                  A soma dos pagamentos ({formatBrl(s.paymentsTotal)}) é diferente do preço (
                  {formatBrl(s.price)}). Ajuste antes de confirmar.
                </p>
              ) : null}
            </section>
          </>
        )}

        {s.status === 'draft' && panel !== 'edit' ? (
          <section className="card" aria-labelledby="actions-title">
            <h2 id="actions-title">Rascunho</h2>
            <p className="list-meta">
              O rascunho não muda o estoque. Ao confirmar, o veículo fica vendido
              {s.payments.some((p) => p.tradeIn) ? ' e o veículo da troca entra no estoque' : ''}.
            </p>
            {confirm.error ? (
              <p className="form-error" role="alert">
                {confirm.error.message}
              </p>
            ) : null}
            {panel === 'cancel' ? (
              <CancelForm
                title="Descartar rascunho"
                submitLabel="Descartar rascunho"
                onSubmit={cancel}
                onBack={() => setPanel('none')}
              />
            ) : (
              <div className="section-actions">
                <button
                  type="button"
                  className="button primary inline"
                  disabled={confirm.isPending}
                  onClick={() => confirm.mutate()}
                >
                  {confirm.isPending ? 'Confirmando…' : 'Confirmar venda'}
                </button>
                <button type="button" className="button" onClick={() => setPanel('edit')}>
                  Editar rascunho
                </button>
                <button type="button" className="button" onClick={() => setPanel('cancel')}>
                  Descartar
                </button>
              </div>
            )}
          </section>
        ) : null}

        {s.status === 'confirmed' ? (
          <section className="card" aria-labelledby="invoice-title">
            <h2 id="invoice-title">Nota fiscal</h2>
            <SaleIssuanceSection
              saleId={id}
              isOwner={isOwner}
              hasExternalKey={s.externalInvoiceKey !== null}
            />
            {s.externalInvoiceKey ? (
              <p>Chave informada: {formatNfeKey(s.externalInvoiceKey)}</p>
            ) : null}
            {/* Com nota pelo NotaMotors, não cabe chave de nota emitida fora. */}
            {activeIssuance ? null : (
              <InvoiceForm current={s.externalInvoiceKey} onSubmit={setInvoice} />
            )}
          </section>
        ) : null}

        {s.status === 'confirmed' && isOwner ? (
          <section className="card danger-zone" aria-labelledby="cancel-title">
            <h2 id="cancel-title">Cancelar venda</h2>
            {s.payments.some((p) => p.tradeIn) ? (
              <p className="list-meta">
                Venda com veículo na troca não pode ser cancelada por aqui; fale com o contador.
              </p>
            ) : activeIssuance ? (
              <p className="list-meta">
                Venda com nota emitida (ou em emissão) pelo NotaMotors: o cancelamento da nota ainda
                não está disponível; fale com o contador.
              </p>
            ) : panel === 'cancel' ? (
              <CancelForm
                title="Cancelar venda"
                submitLabel="Cancelar venda"
                onSubmit={cancel}
                onBack={() => setPanel('none')}
              />
            ) : (
              <>
                <p className="list-meta">O veículo volta a ficar disponível no estoque.</p>
                <div className="section-actions">
                  <button
                    type="button"
                    className="button danger"
                    onClick={() => setPanel('cancel')}
                  >
                    Cancelar venda
                  </button>
                </div>
              </>
            )}
          </section>
        ) : null}
      </div>
    </AppLayout>
  );
}
