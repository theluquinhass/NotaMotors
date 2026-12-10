import { zodResolver } from '@hookform/resolvers/zod';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  expenseInputSchema,
  formatBrlInput,
  type ExpenseFormValues,
  type ExpenseInput,
  type ExpenseResponse,
} from '@notamotors/shared';
import { useForm } from 'react-hook-form';
import { Field } from '../../components/field';
import { applyServerErrors } from '../../components/form-errors';
import { SelectField } from '../../components/select-field';

interface ExpenseFormProps {
  /** Mês da página: a despesa nova entra nele. */
  month: string;
  /** Despesa em edição; sem ela, é uma nova. */
  expense?: ExpenseResponse;
  onSave: (input: ExpenseInput) => Promise<unknown>;
  onCancel: () => void;
}

function toForm(month: string, e?: ExpenseResponse): ExpenseFormValues {
  return {
    category: (e?.category ?? '') as ExpenseFormValues['category'],
    description: e?.description ?? '',
    amount: e ? formatBrlInput(e.amount) : '',
    month: e?.month ?? month,
    notes: e?.notes ?? '',
  };
}

export function ExpenseForm({ month, expense, onSave, onCancel }: ExpenseFormProps) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ExpenseFormValues, unknown, ExpenseInput>({
    resolver: zodResolver(expenseInputSchema),
    defaultValues: toForm(month, expense),
  });

  const onSubmit = handleSubmit(async (input) => {
    try {
      await onSave(input);
    } catch (error) {
      applyServerErrors(error, setError);
    }
  });

  return (
    <form
      className="subform"
      onSubmit={onSubmit}
      noValidate
      aria-label={expense ? 'Editar despesa' : 'Nova despesa'}
    >
      <fieldset disabled={isSubmitting}>
        <div className="grid-3">
          <SelectField
            label="Categoria"
            placeholder="Escolha"
            options={EXPENSE_CATEGORIES.map((c) => ({
              value: c,
              label: EXPENSE_CATEGORY_LABELS[c],
            }))}
            registration={register('category')}
            error={errors.category}
          />
          <Field
            label="Descrição"
            placeholder="Ex.: Aluguel do galpão"
            registration={register('description')}
            error={errors.description}
          />
          <Field
            label="Valor (R$)"
            inputMode="decimal"
            placeholder="0,00"
            registration={register('amount')}
            error={errors.amount}
          />
        </div>
        <Field label="Observação" registration={register('notes')} error={errors.notes} />
        {errors.month ? (
          <p className="form-error" role="alert">
            {errors.month.message}
          </p>
        ) : null}
        {errors.root ? (
          <p className="form-error" role="alert">
            {errors.root.message}
          </p>
        ) : null}
        <div className="form-actions">
          <button type="button" className="button" onClick={onCancel}>
            Cancelar
          </button>
          <button type="submit" className="button primary inline">
            {isSubmitting ? 'Salvando…' : 'Salvar despesa'}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
