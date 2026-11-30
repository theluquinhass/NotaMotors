import { zodResolver } from '@hookform/resolvers/zod';
import {
  stockReserveInputSchema,
  type StockReserveFormValues,
  type StockReserveInput,
} from '@notamotors/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { Field } from '../../components/field';
import { applyServerErrors } from '../../components/form-errors';
import { SearchPicker, type PickerOption } from '../../components/search-picker';
import { searchParties } from './pickers';

interface ReserveFormProps {
  onReserve: (input: StockReserveInput) => Promise<unknown>;
  onCancel: () => void;
}

/** Reservar para uma pessoa da loja, com prazo e observação opcionais. */
export function ReserveForm({ onReserve, onCancel }: ReserveFormProps) {
  const [party, setParty] = useState<PickerOption | null>(null);
  const {
    register,
    handleSubmit,
    setValue,
    setError,
    clearErrors,
    formState: { errors, isSubmitting, isSubmitted },
  } = useForm<StockReserveFormValues, unknown, StockReserveInput>({
    resolver: zodResolver(stockReserveInputSchema),
    defaultValues: { partyId: '', until: '', note: '' },
  });

  const pick = (option: PickerOption | null) => {
    setParty(option);
    setValue('partyId', option?.id ?? '', { shouldValidate: isSubmitted });
    if (option) clearErrors('partyId');
  };

  const onSubmit = handleSubmit(async (input) => {
    try {
      await onReserve(input);
    } catch (error) {
      applyServerErrors(error, setError);
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate aria-label="Reservar veículo">
      <fieldset disabled={isSubmitting}>
        <SearchPicker
          label="Reservar para"
          placeholder="Buscar por nome ou CPF/CNPJ"
          queryKey="parties"
          search={searchParties}
          value={party}
          onChange={pick}
          error={errors.partyId?.message}
          notFound={<Link to="/app/pessoas/nova">Cadastrar pessoa</Link>}
        />
        <div className="grid-2">
          <Field
            label="Reservado até"
            type="date"
            hint="Opcional"
            registration={register('until')}
            error={errors.until}
          />
          <Field label="Observação" registration={register('note')} error={errors.note} />
        </div>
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
            {isSubmitting ? 'Reservando…' : 'Confirmar reserva'}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
