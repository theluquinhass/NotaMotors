import { formatBrl, type Money } from '@notamotors/shared';
import { useId, useState } from 'react';

export interface MonthPoint {
  /** AAAA-MM */
  month: string;
  revenue: Money;
  grossProfit: Money;
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** "2026-11" → "nov/26" */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-');
  return `${MONTHS[Number(m) - 1]}/${y!.slice(2)}`;
}

/** Valor curto para o eixo: "R$ 50 mil". Arredonda para reais inteiros (só exibição). */
function compactBrl(cents: Money): string {
  const reais = Math.round(cents / 100);
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(reais);
}

/** Teto "redondo" para o eixo (1, 2 ou 5 × 10^n), em centavos. */
function niceCeil(value: number): number {
  if (value <= 0) return 0;
  const exp = 10 ** Math.floor(Math.log10(value));
  const f = value / exp;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * exp;
}

/** Barra com a ponta arredondada longe da linha de base (raio 4px). */
function barPath(x: number, w: number, yBase: number, yEnd: number): string {
  const h = Math.abs(yBase - yEnd);
  const r = Math.min(4, w / 2, h);
  if (h === 0) return '';
  if (yEnd < yBase) {
    // Para cima.
    return `M${x},${yBase}V${yEnd + r}Q${x},${yEnd} ${x + r},${yEnd}H${x + w - r}Q${x + w},${yEnd} ${x + w},${yEnd + r}V${yBase}Z`;
  }
  // Para baixo (prejuízo).
  return `M${x},${yBase}V${yEnd - r}Q${x},${yEnd} ${x + r},${yEnd}H${x + w - r}Q${x + w},${yEnd} ${x + w},${yEnd - r}V${yBase}Z`;
}

const W = 640;
const H = 200;
const PAD = { top: 12, right: 8, bottom: 24, left: 56 };

/**
 * Faturamento × lucro bruto por mês (barras agrupadas, um eixo só, em reais).
 * Duas séries: legenda sempre visível, dica ao passar o mouse e tabela equivalente.
 */
export function RevenueChart({ data }: { data: MonthPoint[] }) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);

  const max = niceCeil(Math.max(0, ...data.flatMap((d) => [d.revenue, d.grossProfit])));
  const minRaw = Math.min(0, ...data.map((d) => d.grossProfit));
  const min = minRaw < 0 ? -niceCeil(-minRaw) : 0;
  const span = max - min || 1;
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const y = (v: number) => PAD.top + ((max - v) / span) * plotH;
  const base = y(0);
  const groupW = plotW / Math.max(1, data.length);
  const barW = Math.min(22, groupW * 0.3);
  const ticks = [max, max / 2, 0, ...(min < 0 ? [min] : [])].filter(
    (v, i, all) => all.indexOf(v) === i,
  );

  const hovered = hover === null ? null : data[hover];

  return (
    <div className="viz">
      <ul className="viz-legend" aria-label="Legenda">
        <li>
          <span className="viz-swatch series-1" aria-hidden="true" />
          Faturamento
        </li>
        <li>
          <span className="viz-swatch series-2" aria-hidden="true" />
          Lucro bruto
        </li>
      </ul>

      <div className="viz-plot">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-labelledby={`${id}-title`}
          onMouseLeave={() => setHover(null)}
        >
          <title id={`${id}-title`}>
            Faturamento e lucro bruto nos últimos {data.length} meses (valores na tabela abaixo)
          </title>

          {ticks.map((t) => (
            <g key={t}>
              <line
                className={t === 0 ? 'viz-baseline' : 'viz-grid'}
                x1={PAD.left}
                x2={W - PAD.right}
                y1={y(t)}
                y2={y(t)}
              />
              <text className="viz-axis" x={PAD.left - 8} y={y(t)} textAnchor="end" dy="0.32em">
                {compactBrl(t)}
              </text>
            </g>
          ))}

          {data.map((d, i) => {
            const cx = PAD.left + groupW * i + groupW / 2;
            const x1 = cx - barW - 1;
            const x2 = cx + 1;
            return (
              <g key={d.month}>
                {hover === i ? (
                  <rect
                    className="viz-hover-band"
                    x={PAD.left + groupW * i + 2}
                    y={PAD.top}
                    width={groupW - 4}
                    height={plotH}
                    rx={6}
                  />
                ) : null}
                <path className="viz-bar series-1" d={barPath(x1, barW, base, y(d.revenue))} />
                <path className="viz-bar series-2" d={barPath(x2, barW, base, y(d.grossProfit))} />
                <text className="viz-axis" x={cx} y={H - 6} textAnchor="middle">
                  {monthLabel(d.month)}
                </text>
                {/* Área de toque maior que as barras (só mouse; teclado e leitor de tela usam a tabela). */}
                <rect
                  className="viz-hit"
                  x={PAD.left + groupW * i}
                  y={PAD.top}
                  width={groupW}
                  height={plotH}
                  onMouseEnter={() => setHover(i)}
                />
              </g>
            );
          })}
        </svg>

        {hovered && hover !== null ? (
          <div
            // Ao lado do mês, sem cobrir as barras: à esquerda nos meses da direita.
            className={`viz-tooltip ${hover >= data.length / 2 ? 'to-left' : 'to-right'}`}
            aria-hidden="true"
            style={{
              left: `${((PAD.left + groupW * (hover >= data.length / 2 ? hover : hover + 1)) / W) * 100}%`,
            }}
          >
            <strong>{monthLabel(hovered.month)}</strong>
            <span>
              <span className="viz-swatch series-1" aria-hidden="true" />
              Faturamento <b>{formatBrl(hovered.revenue)}</b>
            </span>
            <span>
              <span className="viz-swatch series-2" aria-hidden="true" />
              Lucro bruto <b>{formatBrl(hovered.grossProfit)}</b>
            </span>
          </div>
        ) : null}
      </div>

      <details className="viz-table">
        <summary>Ver em tabela</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Mês</th>
              <th scope="col">Faturamento</th>
              <th scope="col">Lucro bruto</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.month}>
                <th scope="row">{monthLabel(d.month)}</th>
                <td>{formatBrl(d.revenue)}</td>
                <td className={d.grossProfit < 0 ? 'negative' : undefined}>
                  {formatBrl(d.grossProfit)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
