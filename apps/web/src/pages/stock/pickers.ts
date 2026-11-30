import { formatPlate, type PartyListResponse, type VehicleListResponse } from '@notamotors/shared';
import { api } from '../../api/client';
import type { PickerOption } from '../../components/search-picker';
import { formatDocument, partyTypeLabel } from '../parties/party-labels';
import { vehicleTitle } from '../vehicles/vehicle-labels';

/** Busca de pessoas para os seletores (vendedor, reserva). */
export async function searchParties(term: string): Promise<PickerOption[]> {
  const data = await api<PartyListResponse>(
    `/parties?${new URLSearchParams({ q: term, page: '1' })}`,
  );
  return data.items.map((p) => ({
    id: p.id,
    title: p.tradeName ?? p.name,
    meta: `${partyTypeLabel(p)} · ${formatDocument(p)}`,
  }));
}

/** Busca de veículos já cadastrados. */
export async function searchVehicles(term: string): Promise<PickerOption[]> {
  const data = await api<VehicleListResponse>(
    `/vehicles?${new URLSearchParams({ q: term, page: '1' })}`,
  );
  return data.items.map((v) => ({
    id: v.id,
    title: vehicleTitle(v),
    meta: [
      `${v.manufactureYear}/${v.modelYear}`,
      v.plate ? formatPlate(v.plate) : 'Sem placa',
      `Chassi ${v.chassis}`,
    ].join(' · '),
  }));
}
