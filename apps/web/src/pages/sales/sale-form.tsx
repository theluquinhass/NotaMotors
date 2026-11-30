import {
  formatBrl,
  parseBrl,
  type SaleCreateInput,
  type StockEntryResponse,
} from '@notamotors/shared';
import { useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { Link } from 'react-router';
import { Field } from '../../components/field';
import { applyServerErrors } from '../../components/form-errors';
import { SearchPicker, type PickerOption } from '../../components/search-picker';
import { searchParties } from '../stock/pickers';
import { PaymentFields } from './payment-fields';
import { emptyPayment, saleResolver, type SaleFormValues } from './sale-form-values';

/** O que a tela precisa saber da entrada para avisar (custo e reserva). */
export type SaleEntryInfo = Pick<StockEntryResponse, 'totalCost' | 'reservedParty'>;

interface SaleFormProps {
  defaultValues: SaleFormValues;
  /** Comprador já escolhido (edição do rascunho). */
  buyer: PickerOption | null;
  entry: SaleEntryInfo | null;
  submitLabel: string;
  onSubmit: (input: SaleCreateInput) => Promise<unknown>;
  onCancel?: () => void;
}

const toCents = (v: string) => parseBrl(v ?? '') ?? 0;

export function SaleForm({
  defaultValues,
  buyer: initialBuyer,
  entry,
  submitLabel,
  onSubmit,
  onCancel,
}: SaleFormProps) {
  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    clearErrors,
    formState: { errors, isSubmitting, isSubmitted },
  } = useForm<SaleFormValues, unknown, SaleCreateInput>({
    resolver: saleResolver,
    defaultValues,
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'payments' });
  const [buyer, setBuyer] = useState<PickerOption | null>(initialBuyer);

  const buyerId = useWatch({ control, name: 'buyerPartyId' });
  const price = toCents(useWatch({ control, name: 'price' }));
  const payments = useWatch({ control, name: 'payments' });
  const paid = payments.reduce((sum, p) => sum + toCents(p.amount), 0);

  const submit = handleSubmit(async (input) => {
    try {
      await onSubmit(input);
    } catch (error) {
      applyServerErrors(error, setError);
    }
  });

  const belowCost = entry && price > 0 && price < entry.totalCost;
  const reservedForOther =
    entry?.reservedParty && buyerId && entry.reservedParty.id !== buyerId
      ? entry.reservedParty
      : null;
  const paymentsError = errors.payments?.message ?? errors.payments?.root?.message ?? undefined;

  return (
    <form className="card form-wide" onSubmit={submit} noValidate aria-label="Venda">
      <fieldset disabled={isSubmitting}>
        <h2>Comprador</h2>
        <SearchPicker
          label="Quem comprou"
          placeholder="Buscar por nome ou CPF/CNPJ"
          queryKey="parties"
          search={searchParties}
          value={buyer}
          onChange={(o) => {
            setBuyer(o);
            setValue('buyerPartyId', o?.id ?? '', { shouldValidate: isSubmitted });
            if (o) clearErrors('buyerPartyId');
          }}
          error={errors.buyerPartyId?.message}
          notFound={<Link to="/app/pessoas/nova">Cadastrar pessoa</Link>}
        />
        {reservedForOther ? (
          <p className="notice" role="status">
            Este veículo está reservado para {reservedForOther.name}. A venda pode seguir, mas
            confira com quem reservou.
          </p>
        ) : null}

        <h2>Venda</h2>
        <div className="grid-3">
          <Field
            label="Data da venda"
            type="date"
            registration={register('soldOn')}
            error={errors.soldOn}
          />
          <Field
            label="Preço de venda (R$)"
            inputMode="decimal"
            placeholder="0,00"
            registration={register('price')}
            error={errors.price}
          />
        </div>
        {belowCost ? (
          <p className="notice" role="status">
            Preço abaixo do custo total do veículo ({formatBrl(entry.totalCost)}).
          </p>
        ) : null}

        <h2>Pagamento</h2>
        {fields.map((f, i) => (
          <PaymentFields
            key={f.id}
            index={i}
            control={control}
            register={register}
            setValue={setValue}
            errors={errors.payments}
            onRemove={fields.length > 1 ? () => remove(i) : undefined}
          />
        ))}
        <div className="section-actions">
          <button type="button" className="button" onClick={() => append(emptyPayment())}>
            Adicionar forma de pagamento
          </button>
        </div>
        <p className={`payment-sum ${paid === price ? 'field-hint' : 'notice'}`} role="status">
          Soma dos pagamentos: {formatBrl(paid)} de {formatBrl(price)}
          {paid !== price && price > 0
            ? paid < price
              ? ` (faltam ${formatBrl(price - paid)})`
              : ` (sobram ${formatBrl(paid - price)})`
            : ''}
          . Para confirmar a venda, a soma precisa ser igual ao preço.
        </p>
        {paymentsError ? (
          <p className="form-error" role="alert">
            {paymentsError}
          </p>
        ) : null}

        <div className="field">
          <label htmlFor="sale-notes">Observações</label>
          <textarea id="sale-notes" rows={3} {...register('notes')} />
        </div>

        {errors.root ? (
          <p className="form-error" role="alert">
            {errors.root.message}
          </p>
        ) : null}
        <div className="form-actions">
          {onCancel ? (
            <button type="button" className="button" onClick={onCancel}>
              Cancelar
            </button>
          ) : null}
          <button type="submit" className="button primary inline">
            {isSubmitting ? 'Salvando…' : submitLabel}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
