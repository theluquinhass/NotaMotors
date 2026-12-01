import {
  formatBrl,
  PREPARATION_COST_CATEGORY_LABELS,
  type PreparationCostInput,
  type StockEntryDetailResponse,
} from '@notamotors/shared';
import { useState } from 'react';
import { api } from '../../api/client';
import { formatDate } from '../../format';
import { CostForm } from './cost-form';

interface CostsSectionProps {
  entry: StockEntryDetailResponse;
  onSaved: (entry: StockEntryDetailResponse) => void;
}

/** Custos de preparação, totais e margem sobre o preço anunciado. */
export function CostsSection({ entry, onSaved }: CostsSectionProps) {
  // 'new' = formulário de custo novo; id = custo em edição.
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const locked = entry.status === 'sold';
  const base = `/stock/${entry.id}/costs`;

  const save = async (input: PreparationCostInput) => {
    const isNew = editing === 'new';
    const data = await api<StockEntryDetailResponse>(isNew ? base : `${base}/${editing}`, {
      method: isNew ? 'POST' : 'PUT',
      body: input,
    });
    onSaved(data);
    setEditing(null);
  };

  const remove = async (costId: string) => {
    setDeleteError(null);
    try {
      onSaved(await api<StockEntryDetailResponse>(`${base}/${costId}`, { method: 'DELETE' }));
      setConfirmDelete(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Não foi possível excluir.');
    }
  };

  // Esta seção só aparece para o dono, que sempre recebe os valores.
  const totalCost = entry.totalCost ?? 0;
  const margin = entry.askingPrice !== null ? entry.askingPrice - totalCost : null;

  return (
    <section className="card" aria-labelledby="costs-title">
      <h2 id="costs-title">Custos de preparação</h2>
      {locked ? (
        <p className="field-hint">Veículo vendido: os custos não podem mais ser alterados.</p>
      ) : null}

      {entry.costs.length === 0 ? (
        <p className="list-meta">Nenhum custo lançado.</p>
      ) : (
        <ul className="costs" aria-label="Custos lançados">
          {entry.costs.map((c) =>
            editing === c.id ? (
              <li key={c.id}>
                <CostForm cost={c} onSave={save} onCancel={() => setEditing(null)} />
              </li>
            ) : (
              <li key={c.id}>
                <div className="list-row">
                  <span className="list-title">{c.description}</span>
                  <span className="price">{formatBrl(c.amount)}</span>
                </div>
                <span className="list-meta">
                  {[
                    PREPARATION_COST_CATEGORY_LABELS[c.category],
                    formatDate(c.incurredOn),
                    c.supplier?.name,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                {!locked ? (
                  <div className="row-actions">
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => setEditing(c.id)}
                      aria-label={`Editar ${c.description}`}
                    >
                      Editar
                    </button>
                    {confirmDelete === c.id ? (
                      <>
                        <button
                          type="button"
                          className="link-button danger"
                          onClick={() => void remove(c.id)}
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
                        onClick={() => setConfirmDelete(c.id)}
                        aria-label={`Excluir ${c.description}`}
                      >
                        Excluir
                      </button>
                    )}
                  </div>
                ) : null}
              </li>
            ),
          )}
        </ul>
      )}
      {deleteError ? (
        <p className="form-error" role="alert">
          {deleteError}
        </p>
      ) : null}

      {editing === 'new' ? (
        <CostForm onSave={save} onCancel={() => setEditing(null)} />
      ) : !locked ? (
        <div className="section-actions">
          <button type="button" className="button" onClick={() => setEditing('new')}>
            Adicionar custo
          </button>
        </div>
      ) : null}

      <dl className="totals">
        <div>
          <dt>Compra</dt>
          <dd>{entry.acquisition ? formatBrl(entry.acquisition.amount ?? 0) : '—'}</dd>
        </div>
        <div>
          <dt>Preparação</dt>
          <dd>{formatBrl(entry.preparationTotal ?? 0)}</dd>
        </div>
        <div className="total">
          <dt>Custo total</dt>
          <dd>{formatBrl(totalCost)}</dd>
        </div>
        {margin !== null && entry.askingPrice !== null ? (
          <div>
            <dt>Margem pelo preço anunciado ({formatBrl(entry.askingPrice)})</dt>
            <dd className={margin < 0 ? 'negative' : undefined}>{formatBrl(margin)}</dd>
          </div>
        ) : null}
      </dl>
    </section>
  );
}
