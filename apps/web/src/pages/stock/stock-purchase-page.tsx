import { zodResolver } from '@hookform/resolvers/zod';
import {
  INVOICE_ISSUER_LABELS,
  INVOICE_ISSUERS,
  stockPurchaseInputSchema,
  type MeResponse,
  type StockEntryDetailResponse,
  type StockPurchaseFormValues,
  type StockPurchaseInput,
} from '@notamotors/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm, useWatch, type Resolver } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { api, ApiError } from '../../api/client';
import { AppLayout } from '../../components/app-layout';
import { Field } from '../../components/field';
import { applyServerErrors } from '../../components/form-errors';
import { SearchPicker, type PickerOption } from '../../components/search-picker';
import { SelectField } from '../../components/select-field';
import { EMPTY_VEHICLE, VehicleFields } from '../../components/vehicle-fields';
import { todayIso } from '../../format';
import { searchParties, searchVehicles } from './pickers';
import { EMPTY_RENAVE_FORM, RenaveFields } from './renave-fields';

type VehicleMode = 'new' | 'existing';

function emptyForm(): StockPurchaseFormValues {
  const today = todayIso();
  return {
    vehicleId: '',
    vehicle: EMPTY_VEHICLE,
    sellerPartyId: '',
    acquiredOn: today,
    amount: '',
    entryDate: today,
    entryKm: '',
    askingPrice: '',
    invoiceKey: '',
    invoiceNumber: '',
    invoiceSeries: '',
    invoiceIssuer: '',
    notes: '',
    documents: EMPTY_RENAVE_FORM,
  };
}

const schemaResolver = zodResolver(stockPurchaseInputSchema);

/** Valida só o lado escolhido: veículo novo (campos) ou já cadastrado (seletor). */
function resolverFor(
  mode: VehicleMode,
): Resolver<StockPurchaseFormValues, unknown, StockPurchaseInput> {
  return (values, context, options) =>
    schemaResolver(
      {
        ...values,
        vehicle: mode === 'new' ? values.vehicle : null,
        vehicleId: mode === 'existing' ? values.vehicleId : null,
      },
      context,
      options,
    );
}

/** 409 da API: em qual campo mostrar. */
function conflictField(error: unknown): 'vehicleId' | 'vehicle.chassis' | 'vehicle.renavam' {
  const message = error instanceof ApiError ? error.message : '';
  if (message.includes('RENAVAM')) return 'vehicle.renavam';
  if (message.includes('chassi')) return 'vehicle.chassis';
  return 'vehicleId';
}

export function StockPurchasePage({ me }: { me: MeResponse }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<VehicleMode>('new');
  const [seller, setSeller] = useState<PickerOption | null>(null);
  const [vehicle, setVehicle] = useState<PickerOption | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    setError,
    clearErrors,
    control,
    formState: { errors, isSubmitting, isSubmitted },
  } = useForm<StockPurchaseFormValues, unknown, StockPurchaseInput>({
    resolver: resolverFor(mode),
    defaultValues: emptyForm(),
  });
  const signatureKind = useWatch({ control, name: 'documents.sellerSignatureKind' });

  const pickSeller = (option: PickerOption | null) => {
    setSeller(option);
    setValue('sellerPartyId', option?.id ?? '', { shouldValidate: isSubmitted });
    if (option) clearErrors('sellerPartyId');
  };

  const pickVehicle = (option: PickerOption | null) => {
    setVehicle(option);
    setValue('vehicleId', option?.id ?? '', { shouldValidate: isSubmitted });
    if (option) clearErrors('vehicleId');
  };

  const onSubmit = handleSubmit(async (input) => {
    try {
      const entry = await api<StockEntryDetailResponse>('/stock/purchases', {
        method: 'POST',
        body: input,
      });
      queryClient.setQueryData(['stock', entry.id], entry);
      void queryClient.invalidateQueries({ queryKey: ['stock'] });
      void queryClient.invalidateQueries({ queryKey: ['vehicles'] });
      await navigate(`/app/estoque/${entry.id}`);
    } catch (error) {
      applyServerErrors(error, setError, { 409: conflictField(error) });
    }
  });

  return (
    <AppLayout me={me}>
      <p className="breadcrumb">
        <Link to="/app/estoque">Estoque</Link>
      </p>
      <h1>Entrada por compra</h1>

      {me.role !== 'owner' ? (
        <p className="notice">Só o dono da loja dá entrada de veículos por compra.</p>
      ) : (
        <form className="card form-wide" onSubmit={onSubmit} noValidate>
          <fieldset disabled={isSubmitting}>
            <h2>Vendedor</h2>
            <SearchPicker
              label="Quem vendeu"
              placeholder="Buscar por nome ou CPF/CNPJ"
              queryKey="parties"
              search={searchParties}
              value={seller}
              onChange={pickSeller}
              error={errors.sellerPartyId?.message}
              notFound={<Link to="/app/pessoas/nova">Cadastrar pessoa</Link>}
            />

            <h2>Veículo</h2>
            <div className="field">
              <span className="field-label" id="vehicle-mode-label">
                O veículo já está cadastrado?
              </span>
              <div className="radio-group" role="radiogroup" aria-labelledby="vehicle-mode-label">
                <label>
                  <input
                    type="radio"
                    name="vehicle-mode"
                    checked={mode === 'new'}
                    onChange={() => setMode('new')}
                  />{' '}
                  Cadastrar agora
                </label>
                <label>
                  <input
                    type="radio"
                    name="vehicle-mode"
                    checked={mode === 'existing'}
                    onChange={() => setMode('existing')}
                  />{' '}
                  Já cadastrado
                </label>
              </div>
            </div>

            {mode === 'new' ? (
              <VehicleFields
                register={(name) => register(`vehicle.${name}`)}
                errors={errors.vehicle}
              />
            ) : (
              <SearchPicker
                label="Veículo"
                placeholder="Buscar por placa, chassi, marca ou modelo"
                queryKey="vehicles"
                search={searchVehicles}
                value={vehicle}
                onChange={pickVehicle}
                error={errors.vehicleId?.message}
              />
            )}
            {mode === 'new' && errors.vehicleId ? (
              <p className="form-error" role="alert">
                {errors.vehicleId.message}
              </p>
            ) : null}

            <h2>Compra</h2>
            <div className="grid-3">
              <Field
                label="Data da compra"
                type="date"
                registration={register('acquiredOn')}
                error={errors.acquiredOn}
              />
              <Field
                label="Valor da compra (R$)"
                inputMode="decimal"
                placeholder="0,00"
                registration={register('amount')}
                error={errors.amount}
              />
              <Field
                label="Preço anunciado (R$)"
                inputMode="decimal"
                placeholder="0,00"
                hint="Opcional"
                registration={register('askingPrice')}
                error={errors.askingPrice}
              />
              <Field
                label="Data de entrada no estoque"
                type="date"
                registration={register('entryDate')}
                error={errors.entryDate}
              />
              <Field
                label="Quilometragem na entrada"
                inputMode="numeric"
                hint="0 para veículo 0 km"
                registration={register('entryKm')}
                error={errors.entryKm}
              />
            </div>

            <h2>Nota de entrada</h2>
            <p className="field-hint section-hint">
              Opcional agora; pode ser preenchida depois de emitida.
            </p>
            <div className="grid-3">
              <Field
                label="Chave de acesso"
                inputMode="numeric"
                hint="44 números"
                registration={register('invoiceKey')}
                error={errors.invoiceKey}
              />
              <Field
                label="Número"
                inputMode="numeric"
                registration={register('invoiceNumber')}
                error={errors.invoiceNumber}
              />
              <Field
                label="Série"
                inputMode="numeric"
                registration={register('invoiceSeries')}
                error={errors.invoiceSeries}
              />
              <SelectField
                label="Quem emitiu"
                placeholder="Não informado"
                options={INVOICE_ISSUERS.map((i) => ({
                  value: i,
                  label: INVOICE_ISSUER_LABELS[i],
                }))}
                registration={register('invoiceIssuer')}
                error={errors.invoiceIssuer}
              />
            </div>

            <h2>Documentos para o RENAVE</h2>
            <p className="field-hint section-hint">
              Opcional agora; pode ser completado depois, na página do veículo.
            </p>
            <RenaveFields
              register={(name) => register(`documents.${name}`)}
              errors={errors.documents}
              signatureKind={signatureKind}
            />

            <div className="field">
              <label htmlFor="purchase-notes">Observações</label>
              <textarea id="purchase-notes" rows={3} {...register('notes')} />
            </div>

            {errors.root ? (
              <p className="form-error" role="alert">
                {errors.root.message}
              </p>
            ) : null}
            <div className="form-actions">
              <Link className="button" to="/app/estoque">
                Cancelar
              </Link>
              <button type="submit" className="button primary inline">
                {isSubmitting ? 'Salvando…' : 'Dar entrada'}
              </button>
            </div>
          </fieldset>
        </form>
      )}
    </AppLayout>
  );
}
