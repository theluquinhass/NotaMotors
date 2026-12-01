import {
  formatBrlInput,
  formatPlate,
  saleCreateInputSchema,
  type PaymentMethod,
  type SaleCreateInput,
  type SaleResponse,
  type VehicleFormValues,
} from '@notamotors/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import type { Resolver } from 'react-hook-form';
import { EMPTY_VEHICLE } from '../../components/vehicle-fields';
import { todayIso } from '../../format';
import { vehicleTitle } from '../vehicles/vehicle-labels';

export interface TradeInFormValues {
  /** Cadastrar o veículo agora ou escolher um já cadastrado. */
  mode: 'new' | 'existing';
  vehicleId: string;
  /** Rótulo do veículo escolhido (só para a tela). */
  label: string;
  vehicle: VehicleFormValues;
  km: string;
}

export interface PaymentFormValues {
  method: PaymentMethod | '';
  amount: string;
  notes: string;
  tradeIn: TradeInFormValues;
}

export interface SaleFormValues {
  stockEntryId: string;
  buyerPartyId: string;
  /** Quem vendeu; vazio = o usuário logado. */
  salespersonUserId: string;
  soldOn: string;
  price: string;
  payments: PaymentFormValues[];
  notes: string;
}

export const emptyTradeIn = (): TradeInFormValues => ({
  mode: 'new',
  vehicleId: '',
  label: '',
  vehicle: EMPTY_VEHICLE,
  km: '',
});

export const emptyPayment = (): PaymentFormValues => ({
  method: '',
  amount: '',
  notes: '',
  tradeIn: emptyTradeIn(),
});

export function emptySaleForm(stockEntryId = ''): SaleFormValues {
  return {
    stockEntryId,
    buyerPartyId: '',
    salespersonUserId: '',
    soldOn: todayIso(),
    price: '',
    payments: [emptyPayment()],
    notes: '',
  };
}

/** Rascunho salvo → formulário. A troca volta como "já cadastrado" (pelo id do veículo). */
export function saleToForm(sale: SaleResponse, currentUserId: string): SaleFormValues {
  return {
    stockEntryId: sale.stockEntry.id,
    buyerPartyId: sale.buyer.id,
    // O próprio usuário aparece como a opção vazia ("você").
    salespersonUserId: sale.salesperson.id === currentUserId ? '' : sale.salesperson.id,
    soldOn: sale.soldOn,
    price: formatBrlInput(sale.price),
    notes: sale.notes ?? '',
    payments: sale.payments.map((p) => ({
      method: p.method,
      amount: formatBrlInput(p.amount),
      notes: p.notes ?? '',
      tradeIn: p.tradeIn
        ? {
            ...emptyTradeIn(),
            mode: 'existing',
            vehicleId: p.tradeIn.vehicle.id,
            label: [
              vehicleTitle(p.tradeIn.vehicle),
              p.tradeIn.vehicle.plate ? formatPlate(p.tradeIn.vehicle.plate) : null,
            ]
              .filter(Boolean)
              .join(' · '),
            km: String(p.tradeIn.km),
          }
        : emptyTradeIn(),
    })),
  };
}

/** Formulário → corpo da API: a troca só vai na forma "troca", e só o lado escolhido. */
export function formToInput(values: SaleFormValues) {
  return {
    ...values,
    payments: values.payments.map((p) => ({
      method: p.method,
      amount: p.amount,
      notes: p.notes,
      tradeIn:
        p.method === 'trade_in'
          ? {
              vehicleId: p.tradeIn.mode === 'existing' ? p.tradeIn.vehicleId : null,
              vehicle: p.tradeIn.mode === 'new' ? p.tradeIn.vehicle : null,
              km: p.tradeIn.km,
            }
          : null,
    })),
  };
}

const schemaResolver = zodResolver(saleCreateInputSchema);

export const saleResolver: Resolver<SaleFormValues, unknown, SaleCreateInput> = (
  values,
  context,
  options,
) =>
  schemaResolver(formToInput(values) as never, context, options as never) as ReturnType<
    Resolver<SaleFormValues, unknown, SaleCreateInput>
  >;
