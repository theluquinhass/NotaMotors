import { zodResolver } from '@hookform/resolvers/zod';
import {
  formatPlate,
  VEHICLE_CATEGORY_LABELS,
  VEHICLE_FUEL_LABELS,
  VEHICLE_FUELS,
  vehicleInputSchema,
  type MeResponse,
  type VehicleFormValues,
  type VehicleInput,
  type VehicleResponse,
} from '@notamotors/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { api, ApiError } from '../../api/client';
import { AppLayout } from '../../components/app-layout';
import { Field } from '../../components/field';
import { applyServerErrors } from '../../components/form-errors';
import { SelectField } from '../../components/select-field';

const EMPTY: VehicleFormValues = {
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

function toForm(v: VehicleResponse): VehicleFormValues {
  const blank = (s: string | null) => s ?? '';
  return {
    category: v.category,
    chassis: v.chassis,
    renavam: blank(v.renavam),
    plate: v.plate ? formatPlate(v.plate) : '',
    brand: v.brand,
    model: v.model,
    version: blank(v.version),
    manufactureYear: String(v.manufactureYear),
    modelYear: String(v.modelYear),
    color: blank(v.color),
    fuel: v.fuel ?? '',
    notes: blank(v.notes),
  };
}

export function VehicleFormPage({ me }: { me: MeResponse }) {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const existing = useQuery({
    queryKey: ['vehicles', id],
    queryFn: () => api<VehicleResponse>(`/vehicles/${id}`),
    enabled: !isNew,
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<VehicleFormValues, unknown, VehicleInput>({
    resolver: zodResolver(vehicleInputSchema),
    defaultValues: EMPTY,
  });

  useEffect(() => {
    if (existing.data) reset(toForm(existing.data));
  }, [existing.data, reset]);

  const onSubmit = handleSubmit(async (input) => {
    try {
      const saved = await api<VehicleResponse>(isNew ? '/vehicles' : `/vehicles/${id}`, {
        method: isNew ? 'POST' : 'PUT',
        body: input,
      });
      queryClient.setQueryData(['vehicles', saved.id], saved);
      void queryClient.invalidateQueries({ queryKey: ['vehicles'] });
      await navigate('/app/veiculos');
    } catch (error) {
      // 409: chassi ou RENAVAM repetido; a mensagem do servidor diz qual.
      const duplicateField =
        error instanceof ApiError && error.message.includes('RENAVAM') ? 'renavam' : 'chassis';
      applyServerErrors(error, setError, { 409: duplicateField });
    }
  });

  if (!isNew && existing.error instanceof ApiError && existing.error.status === 404) {
    return (
      <AppLayout me={me}>
        <h1>Veículo não encontrado</h1>
        <Link to="/app/veiculos">Voltar para a lista</Link>
      </AppLayout>
    );
  }

  return (
    <AppLayout me={me}>
      <p className="breadcrumb">
        <Link to="/app/veiculos">Veículos</Link>
      </p>
      <h1>{isNew ? 'Novo veículo' : 'Editar veículo'}</h1>
      {!isNew && existing.isPending ? <p role="status">Carregando…</p> : null}

      <form className="card form-wide" onSubmit={onSubmit} noValidate>
        <fieldset disabled={isSubmitting || (!isNew && existing.isPending)}>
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

          <h2>Identificação</h2>
          <div className="grid-3">
            <Field
              label="Chassi"
              hint="17 letras e números"
              autoCapitalize="characters"
              spellCheck={false}
              registration={register('chassis')}
              error={errors.chassis}
            />
            <Field
              label="Placa"
              hint="Em branco para 0 km"
              autoCapitalize="characters"
              registration={register('plate')}
              error={errors.plate}
            />
            <Field
              label="RENAVAM"
              hint="Em branco para 0 km"
              inputMode="numeric"
              registration={register('renavam')}
              error={errors.renavam}
            />
          </div>

          <h2>Modelo</h2>
          <div className="grid-3">
            <Field label="Marca" registration={register('brand')} error={errors.brand} />
            <Field label="Modelo" registration={register('model')} error={errors.model} />
            <Field label="Versão" registration={register('version')} error={errors.version} />
            <Field
              label="Ano de fabricação"
              inputMode="numeric"
              registration={register('manufactureYear')}
              error={errors.manufactureYear}
            />
            <Field
              label="Ano do modelo"
              inputMode="numeric"
              registration={register('modelYear')}
              error={errors.modelYear}
            />
            <Field label="Cor" registration={register('color')} error={errors.color} />
            <SelectField
              label="Combustível"
              placeholder="Não informado"
              options={VEHICLE_FUELS.map((f) => ({ value: f, label: VEHICLE_FUEL_LABELS[f] }))}
              registration={register('fuel')}
              error={errors.fuel}
            />
          </div>

          <div className="field">
            <label htmlFor="vehicle-notes">Observações</label>
            <textarea id="vehicle-notes" rows={3} {...register('notes')} />
          </div>

          {errors.root ? (
            <p className="form-error" role="alert">
              {errors.root.message}
            </p>
          ) : null}
          <div className="form-actions">
            <Link className="button" to="/app/veiculos">
              Cancelar
            </Link>
            <button type="submit" className="button primary inline">
              {isSubmitting ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
        </fieldset>
      </form>
    </AppLayout>
  );
}
