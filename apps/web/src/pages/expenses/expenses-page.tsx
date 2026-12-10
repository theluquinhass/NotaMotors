import {
  EXPENSE_CATEGORY_LABELS,
  formatBrl,
  isMonth,
  shiftMonth,
  type ExpenseInput,
  type ExpenseMonthResponse,
  type MeResponse,
} from '@notamotors/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../../api/client';
import { AppLayout } from '../../components/app-layout';
import { todayIso } from '../../format';
import { ExpenseForm } from './expense-form';

const MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

/** "2026-11" → "novembro de 2026" */
function monthTitle(month: string): string {
  const [y, m] = month.split('-');
  return `${MONTH_NAMES[Number(m) - 1]} de ${y}`;
}

/** Despesas fixas do mês (aluguel, salários...): base do lucro líquido do painel. Só o dono. */
export function ExpensesPage({ me }: { me: MeResponse }) {
  const [params, setParams] = useSearchParams();
  // O mês vem da URL; o padrão é o mês atual no navegador (o servidor confere o futuro).
  const param = params.get('mes');
  const month = isMonth(param) ? param : todayIso().slice(0, 7);
  const isCurrentOrLater = month >= todayIso().slice(0, 7);
  const queryClient = useQueryClient();

  // 'new' = formulário de despesa nova; id = despesa em edição.
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const list = useQuery({
    queryKey: ['expenses', month],
    queryFn: () => api<ExpenseMonthResponse>(`/expenses?month=${month}`),
    placeholderData: keepPreviousData,
    enabled: me.role === 'owner',
  });

  const goTo = (target: string) => {
    setEditing(null);
    setConfirmDelete(null);
    setActionError(null);
    setParams(target === todayIso().slice(0, 7) ? {} : { mes: target });
  };

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['expenses', month] });
    // O lucro líquido do painel muda junto.
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const save = async (input: ExpenseInput) => {
    const isNew = editing === 'new';
    await api(isNew ? '/expenses' : `/expenses/${editing}`, {
      method: isNew ? 'POST' : 'PUT',
      body: input,
    });
    setEditing(null);
    refresh();
  };

  const remove = useMutation({
    mutationFn: (id: string) => api(`/expenses/${id}`, { method: 'DELETE' }),
    onMutate: () => setActionError(null),
    onSuccess: () => {
      setConfirmDelete(null);
      refresh();
    },
    onError: (error) => setActionError(error.message),
  });

  const copy = useMutation({
    mutationFn: () =>
      api<ExpenseMonthResponse>('/expenses/copy-previous-month', {
        method: 'POST',
        body: { month },
      }),
    onMutate: () => setActionError(null),
    onSuccess: (data) => {
      queryClient.setQueryData(['expenses', month], data);
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (error) => setActionError(error.message),
  });

  if (me.role !== 'owner') {
    return (
      <AppLayout me={me}>
        <h1>Despesas</h1>
        <p className="notice">Só o dono da loja vê e lança as despesas.</p>
      </AppLayout>
    );
  }

  const data = list.data;
  const items = data?.items ?? [];

  return (
    <AppLayout me={me}>
      <div className="page-title">
        <h1>Despesas</h1>
      </div>
      <p className="lead">
        Despesas fixas da loja, como aluguel e salários. Entram no lucro líquido do{' '}
        <Link to="/app">painel</Link>.
      </p>

      <section className="card" aria-labelledby="expenses-month">
        <div className="section-head month-nav">
          <button
            type="button"
            className="button"
            onClick={() => goTo(shiftMonth(month, -1))}
            aria-label="Mês anterior"
          >
            ←
          </button>
          <h2 id="expenses-month">{monthTitle(month)}</h2>
          <button
            type="button"
            className="button"
            onClick={() => goTo(shiftMonth(month, 1))}
            disabled={isCurrentOrLater}
            aria-label="Próximo mês"
          >
            →
          </button>
        </div>

        {list.isError ? (
          <p className="form-error">Não foi possível carregar as despesas.</p>
        ) : !data ? (
          <p role="status">Carregando…</p>
        ) : items.length === 0 ? (
          <div className="empty">
            <p>Nenhuma despesa lançada em {monthTitle(month)}.</p>
            {editing !== 'new' ? (
              <button
                type="button"
                className="button"
                onClick={() => copy.mutate()}
                disabled={copy.isPending}
              >
                {copy.isPending ? 'Copiando…' : 'Copiar do mês anterior'}
              </button>
            ) : null}
          </div>
        ) : (
          <ul className="costs" aria-label="Despesas do mês">
            {items.map((e) =>
              editing === e.id ? (
                <li key={e.id}>
                  <ExpenseForm
                    month={month}
                    expense={e}
                    onSave={save}
                    onCancel={() => setEditing(null)}
                  />
                </li>
              ) : (
                <li key={e.id}>
                  <div className="list-row">
                    <span className="list-title">{e.description}</span>
                    <span className="price">{formatBrl(e.amount)}</span>
                  </div>
                  <span className="list-meta">
                    {[EXPENSE_CATEGORY_LABELS[e.category], e.notes].filter(Boolean).join(' · ')}
                  </span>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => setEditing(e.id)}
                      aria-label={`Editar ${e.description}`}
                    >
                      Editar
                    </button>
                    {confirmDelete === e.id ? (
                      <>
                        <button
                          type="button"
                          className="link-button danger"
                          onClick={() => remove.mutate(e.id)}
                          disabled={remove.isPending}
                        >
                          Confirmar exclusão
                        </button>
                        <button
                          type="button"
                          className="link-button"
                          onClick={() => setConfirmDelete(null)}
                        >
                          Manter
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => setConfirmDelete(e.id)}
                        aria-label={`Excluir ${e.description}`}
                      >
                        Excluir
                      </button>
                    )}
                  </div>
                </li>
              ),
            )}
          </ul>
        )}

        {actionError ? (
          <p className="form-error" role="alert">
            {actionError}
          </p>
        ) : null}

        {editing === 'new' ? (
          <ExpenseForm month={month} onSave={save} onCancel={() => setEditing(null)} />
        ) : data ? (
          <div className="section-actions">
            <button
              type="button"
              className="button primary inline"
              onClick={() => setEditing('new')}
            >
              Adicionar despesa
            </button>
          </div>
        ) : null}

        {data && items.length > 0 ? (
          <dl className="totals">
            <div className="total">
              <dt>Total de {monthTitle(month)}</dt>
              <dd>{formatBrl(data.total)}</dd>
            </div>
          </dl>
        ) : null}
      </section>
    </AppLayout>
  );
}
