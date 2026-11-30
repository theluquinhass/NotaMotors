import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from '@notamotors/shared';
import {
  useWatch,
  type Control,
  type FieldErrors,
  type UseFormRegister,
  type UseFormSetValue,
} from 'react-hook-form';
import { Field } from '../../components/field';
import { SearchPicker } from '../../components/search-picker';
import { SelectField } from '../../components/select-field';
import { VehicleFields } from '../../components/vehicle-fields';
import { searchVehicles } from '../stock/pickers';
import type { SaleCreateInput } from '@notamotors/shared';
import type { SaleFormValues } from './sale-form-values';

interface PaymentFieldsProps {
  index: number;
  control: Control<SaleFormValues, unknown, SaleCreateInput>;
  register: UseFormRegister<SaleFormValues>;
  setValue: UseFormSetValue<SaleFormValues>;
  errors: FieldErrors<SaleFormValues>['payments'];
  onRemove?: () => void;
}

/** Uma forma de pagamento; na troca, também o veículo recebido e o km. */
export function PaymentFields({
  index: i,
  control,
  register,
  setValue,
  errors,
  onRemove,
}: PaymentFieldsProps) {
  const method = useWatch({ control, name: `payments.${i}.method` });
  const mode = useWatch({ control, name: `payments.${i}.tradeIn.mode` });
  const vehicleId = useWatch({ control, name: `payments.${i}.tradeIn.vehicleId` });
  const label = useWatch({ control, name: `payments.${i}.tradeIn.label` });
  const e = errors?.[i];
  const n = i + 1;

  return (
    <fieldset className="payment" aria-label={`Pagamento ${n}`}>
      <div className="grid-3">
        <SelectField
          label={`Forma de pagamento ${n}`}
          placeholder="Escolha"
          options={PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }))}
          registration={register(`payments.${i}.method`)}
          error={e?.method}
        />
        <Field
          label={method === 'trade_in' ? `Valor da troca ${n} (R$)` : `Valor ${n} (R$)`}
          inputMode="decimal"
          placeholder="0,00"
          registration={register(`payments.${i}.amount`)}
          error={e?.amount}
        />
        <Field
          label={`Observação ${n}`}
          hint={method === 'financing' ? 'Ex.: banco e número do contrato' : undefined}
          registration={register(`payments.${i}.notes`)}
          error={e?.notes}
        />
      </div>

      {method === 'trade_in' ? (
        <div className="trade-in">
          <div className="field">
            <span className="field-label" id={`trade-mode-${i}`}>
              Veículo recebido na troca
            </span>
            <div className="radio-group" role="radiogroup" aria-labelledby={`trade-mode-${i}`}>
              <label>
                <input type="radio" value="new" {...register(`payments.${i}.tradeIn.mode`)} />{' '}
                Cadastrar agora
              </label>
              <label>
                <input type="radio" value="existing" {...register(`payments.${i}.tradeIn.mode`)} />{' '}
                Já cadastrado
              </label>
            </div>
          </div>
          {mode === 'new' ? (
            <VehicleFields
              register={(name) => register(`payments.${i}.tradeIn.vehicle.${name}`)}
              errors={e?.tradeIn?.vehicle}
            />
          ) : (
            <SearchPicker
              label={`Veículo da troca ${n}`}
              placeholder="Buscar por placa, chassi, marca ou modelo"
              queryKey="vehicles"
              search={searchVehicles}
              value={vehicleId ? { id: vehicleId, title: label } : null}
              onChange={(o) => {
                setValue(`payments.${i}.tradeIn.vehicleId`, o?.id ?? '');
                setValue(
                  `payments.${i}.tradeIn.label`,
                  o ? [o.title, o.meta].filter(Boolean).join(' · ') : '',
                );
              }}
              error={e?.tradeIn?.vehicleId?.message}
            />
          )}
          {mode === 'new' && e?.tradeIn?.vehicleId ? (
            <p className="form-error" role="alert">
              {e.tradeIn.vehicleId.message}
            </p>
          ) : null}
          <div className="grid-3">
            <Field
              label={`Quilometragem da troca ${n}`}
              inputMode="numeric"
              registration={register(`payments.${i}.tradeIn.km`)}
              error={e?.tradeIn?.km}
            />
          </div>
        </div>
      ) : null}

      {onRemove ? (
        <div className="row-actions">
          <button type="button" className="link-button" onClick={onRemove}>
            Remover pagamento {n}
          </button>
        </div>
      ) : null}
    </fieldset>
  );
}
