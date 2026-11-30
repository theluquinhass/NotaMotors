import { formatPlate, VEHICLE_CATEGORY_LABELS, type VehicleResponse } from '@notamotors/shared';

export function vehicleTitle(v: Pick<VehicleResponse, 'brand' | 'model' | 'version'>): string {
  return [v.brand, v.model, v.version].filter(Boolean).join(' ');
}

export function vehicleMeta(
  v: Pick<VehicleResponse, 'category' | 'plate' | 'manufactureYear' | 'modelYear' | 'color'>,
): string {
  return [
    VEHICLE_CATEGORY_LABELS[v.category],
    `${v.manufactureYear}/${v.modelYear}`,
    v.plate ? formatPlate(v.plate) : 'Sem placa',
    v.color,
  ]
    .filter(Boolean)
    .join(' · ');
}
