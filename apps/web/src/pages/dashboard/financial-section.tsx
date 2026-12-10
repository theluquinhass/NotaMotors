import {
  FINANCIAL_PERIOD_LABELS,
  FINANCIAL_PERIODS,
  formatBrl,
  type FinancialPeriod,
  type FinancialSummaryResponse,
} from '@notamotors/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { api } from '../../api/client';
import { RevenueChart } from '../../components/revenue-chart';
import { formatDate } from '../../format';

const isPeriod = (v: string | null): v is FinancialPeriod =>
  (FINANCIAL_PERIODS as readonly string[]).includes(v ?? '');

/** Margem em % (só exibição). */
function percent(part: number, whole: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 }).format(
    part / whole,
  );
}

function Money({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'positive' | 'negative';
}) {
  return (
    <div className="money-stat">
      <span className="stat-label">{label}</span>
      <span className={`money-value${tone ? ` ${tone}` : ''}`}>{value}</span>
      {hint ? <span className="money-hint">{hint}</span> : null}
    </div>
  );
}

/** Resultados em reais (só para o dono): período, cartões e gráfico de 6 meses. */
export function FinancialSection() {
  const [params, setParams] = useSearchParams();
  const periodParam = params.get('periodo');
  const period: FinancialPeriod = isPeriod(periodParam) ? periodParam : 'month';

  const summary = useQuery({
    queryKey: ['dashboard', 'financial', period],
    queryFn: () => api<FinancialSummaryResponse>(`/dashboard/financial?period=${period}`),
    placeholderData: keepPreviousData,
  });
  const s = summary.data;

  return (
    <section className="card financial" aria-labelledby="financial-title">
      <div className="section-head">
        <h2 id="financial-title">Resultados</h2>
        <nav className="filters compact" aria-label="Período">
          {FINANCIAL_PERIODS.map((p) => (
            <Link
              key={p}
              to={{ search: p === 'month' ? '' : `?periodo=${p}` }}
              aria-current={p === period ? 'page' : undefined}
              onClick={(e) => {
                e.preventDefault();
                setParams(p === 'month' ? {} : { periodo: p }, { replace: true });
              }}
            >
              {FINANCIAL_PERIOD_LABELS[p]}
            </Link>
          ))}
        </nav>
      </div>

      {summary.isPending ? <p role="status">Carregando…</p> : null}
      {summary.isError ? (
        <p className="form-error">Não foi possível carregar os resultados.</p>
      ) : null}

      {s ? (
        <>
          <p className="list-meta financial-period">
            {formatDate(s.period.from)} a {formatDate(s.period.to)}
          </p>
          <div className="money-grid primary">
            <Money
              label="Faturamento"
              value={formatBrl(s.sales.revenue)}
              hint={`${s.sales.count} ${s.sales.count === 1 ? 'venda confirmada' : 'vendas confirmadas'}`}
            />
            <Money
              label="Lucro bruto"
              value={formatBrl(s.sales.grossProfit)}
              tone={
                s.sales.grossProfit < 0
                  ? 'negative'
                  : s.sales.grossProfit > 0
                    ? 'positive'
                    : undefined
              }
              hint={
                s.sales.revenue > 0
                  ? `Margem de ${percent(s.sales.grossProfit, s.sales.revenue)}`
                  : 'Sem vendas no período'
              }
            />
            <Money
              label="Despesas fixas"
              value={formatBrl(s.expenses)}
              hint={s.expenses > 0 ? 'Aluguel, salários e outras' : 'Nenhuma lançada'}
            />
            <Money
              label="Lucro líquido"
              value={formatBrl(s.netProfit)}
              tone={s.netProfit < 0 ? 'negative' : s.netProfit > 0 ? 'positive' : undefined}
              hint={
                s.sales.revenue > 0
                  ? `Margem de ${percent(s.netProfit, s.sales.revenue)}`
                  : 'Bruto − despesas fixas'
              }
            />
          </div>
          <p className="list-meta financial-expenses-link">
            <Link to="/app/despesas">Lançar despesas fixas</Link>
          </p>

          <h3 className="financial-subtitle">Vendas, compras e estoque</h3>
          <div className="money-grid secondary">
            <Money
              label="Ticket médio"
              value={s.sales.averageTicket !== null ? formatBrl(s.sales.averageTicket) : '—'}
              hint="Preço médio por venda"
            />
            <Money
              label="Custo dos vendidos"
              value={formatBrl(s.sales.cost)}
              hint="Compra + preparação"
            />
            <Money
              label="Compras"
              value={formatBrl(s.purchases.amount)}
              hint={`${s.purchases.count} ${s.purchases.count === 1 ? 'veículo' : 'veículos'} (inclui trocas)`}
            />
            <Money
              label="Despesas de preparação"
              value={formatBrl(s.preparationCosts)}
              hint="Custos lançados no período"
            />
            <Money
              label="Capital em estoque"
              value={formatBrl(s.stock.capital)}
              hint={`${s.stock.count} ${s.stock.count === 1 ? 'veículo' : 'veículos'} agora`}
            />
            <Money
              label="Lucro potencial do estoque"
              value={formatBrl(s.stock.potentialProfit)}
              tone={s.stock.potentialProfit < 0 ? 'negative' : undefined}
              hint={`Pelo preço anunciado de ${s.stock.pricedCount} ${s.stock.pricedCount === 1 ? 'veículo' : 'veículos'}`}
            />
          </div>

          <h3 className="financial-chart-title">Últimos 6 meses</h3>
          <RevenueChart data={s.monthly} />

          <p className="field-hint financial-note">
            Lucro bruto = preço de venda − (compra + preparação do veículo). Lucro líquido = lucro
            bruto − despesas fixas dos meses do período (em “Este mês”, o mês inteiro). Os dois
            antes de impostos e comissões.
          </p>
        </>
      ) : null}
    </section>
  );
}
