import { zodResolver } from '@hookform/resolvers/zod';
import {
  formatBrlInput,
  PREPARATION_COST_CATEGORIES,
  PREPARATION_COST_CATEGORY_LABELS,
  preparationCostInputSchema,
  type PreparationCostFormValues,
  type PreparationCostInput,
  type PreparationCostResponse,
} from '@notamotors/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Field } from '../../components/field';
import { applyServerErrors } from '../../components/form-errors';
import { SearchPicker, type PickerOption } from '../../components/search-picker';
import { SelectField } from '../../components/select-field';
import { todayIso } from '../../format';
import { searchParties } from './pickers';

interface CostFormProps {
  /** Custo em edição; sem ele, é um custo novo. */
  cost?: PreparationCostResponse;
  onSave: (input: PreparationCostInput) => Promise<unknown>;
  onCancel: () => void;
}

function toForm(cost?: PreparationCostResponse): PreparationCostFormValues {
  if (!cost) {
    return {
      category: '' as PreparationCostFormValues['category'],
      description: '',
      amount: '',
      incurredOn: todayIso(),
      supplierPartyId: '',
      notes: '',
    };
  }
  return {
    category: cost.category,
    description: cost.description,
    amount: formatBrlInput(cost.amount),
    incurredOn: cost.incurredOn,
    supplierPartyId: cost.supplier?.id ?? '',
    notes: cost.notes ?? '',
  };
}

export function CostForm({ cost, onSave, onCancel }: CostFormProps) {
  const [supplier, setSupplier] = useState<PickerOption | null>(
    cost?.supplier ? { id: cost.supplier.id, title: cost.supplier.name } : null,
  );
  const {
    register,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PreparationCostFormValues, unknown, PreparationCostInput>({
    resolver: zodResolver(preparationCostInputSchema),
    defaultValues: toForm(cost),
  });

  const pickSupplier = (option: PickerOption | null) => {
    setSupplier(option);
    setValue('supplierPartyId', option?.id ?? '');
  };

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
      aria-label={cost ? 'Editar custo' : 'Novo custo'}
    >
      <fieldset disabled={isSubmitting}>
        <div className="grid-3">
          <SelectField
            label="Categoria"
            placeholder="Escolha"
            options={PREPARATION_COST_CATEGORIES.map((c) => ({
              value: c,
              label: PREPARATION_COST_CATEGORY_LABELS[c],
            }))}
            registration={register('category')}
            error={errors.category}
          />
          <Field
            label="Descrição"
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
          <Field
            label="Data"
            type="date"
            registration={register('incurredOn')}
            error={errors.incurredOn}
          />
        </div>
        <SearchPicker
          label="Fornecedor (opcional)"
          placeholder="Buscar oficina, despachante…"
          queryKey="parties"
          search={searchParties}
          value={supplier}
          onChange={pickSupplier}
          error={errors.supplierPartyId?.message}
        />
        <Field label="Observação" registration={register('notes')} error={errors.notes} />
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
            {isSubmitting ? 'Salvando…' : 'Salvar custo'}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
