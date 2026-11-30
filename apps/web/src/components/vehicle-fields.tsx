import {
  VEHICLE_CATEGORY_LABELS,
  VEHICLE_FUEL_LABELS,
  VEHICLE_FUELS,
  type VehicleFormValues,
} from '@notamotors/shared';
import type { FieldErrors, UseFormRegisterReturn } from 'react-hook-form';
import { Field } from './field';
import { SelectField } from './select-field';

export const EMPTY_VEHICLE: VehicleFormValues = {
  category: 'car',
  chassis: '',
  renavam: '',
  plate: '',
  brand: '',
  model: '',
  version: '',
  manufactureYear: '',
  modelYear: '',
  color: '',
  fuel: '',
  notes: '',
};

interface VehicleFieldsProps {
  /** `register` já com o prefixo certo (ex.: `vehicle.` no formulário de compra). */
  register: (name: keyof VehicleFormValues) => UseFormRegisterReturn;
  errors: FieldErrors<VehicleFormValues> | undefined;
}

/** Campos de identificação e modelo do veículo, usados no cadastro e na entrada por compra. */
export function VehicleFields({ register, errors }: VehicleFieldsProps) {
  return (
    <>
      <div className="field">
        <span className="field-label" id="category-label">
          Tipo
        </span>
        <div className="radio-group" role="radiogroup" aria-labelledby="category-label">
          <label>
            <input type="radio" value="car" {...register('category')} />{' '}
            {VEHICLE_CATEGORY_LABELS.car}
          </label>
          <label>
            <input type="radio" value="motorcycle" {...register('category')} />{' '}
            {VEHICLE_CATEGORY_LABELS.motorcycle}
          </label>
        </div>
      </div>

      <div className="grid-3">
        <Field
          label="Chassi"
          hint="17 letras e números"
          autoCapitalize="characters"
          spellCheck={false}
          registration={register('chassis')}
          error={errors?.chassis}
        />
        <Field
          label="Placa"
          hint="Em branco para 0 km"
          autoCapitalize="characters"
          registration={register('plate')}
          error={errors?.plate}
        />
        <Field
          label="RENAVAM"
          hint="Em branco para 0 km"
          inputMode="numeric"
          registration={register('renavam')}
          error={errors?.renavam}
        />
        <Field label="Marca" registration={register('brand')} error={errors?.brand} />
        <Field label="Modelo" registration={register('model')} error={errors?.model} />
        <Field label="Versão" registration={register('version')} error={errors?.version} />
        <Field
          label="Ano de fabricação"
          inputMode="numeric"
          registration={register('manufactureYear')}
          error={errors?.manufactureYear}
        />
        <Field
          label="Ano do modelo"
          inputMode="numeric"
          registration={register('modelYear')}
          error={errors?.modelYear}
        />
        <Field label="Cor" registration={register('color')} error={errors?.color} />
        <SelectField
          label="Combustível"
          placeholder="Não informado"
          options={VEHICLE_FUELS.map((f) => ({ value: f, label: VEHICLE_FUEL_LABELS[f] }))}
          registration={register('fuel')}
          error={errors?.fuel}
        />
      </div>
    </>
  );
}
