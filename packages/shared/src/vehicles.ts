import { z } from 'zod';
import { isValidRenavam, normalizeRenavam } from './renavam.js';

export const VEHICLE_CATEGORIES = ['car', 'motorcycle'] as const;
export type VehicleCategory = (typeof VEHICLE_CATEGORIES)[number];

export const VEHICLE_CATEGORY_LABELS: Record<VehicleCategory, string> = {
  car: 'Carro',
  motorcycle: 'Moto',
};

/** Lista própria; o código de combustível da NF-e (tabela do Denatran) fica para o marco 2. */
export const VEHICLE_FUELS = [
  'flex',
  'gasoline',
  'ethanol',
  'diesel',
  'electric',
  'hybrid',
  'other',
] as const;
export type VehicleFuel = (typeof VEHICLE_FUELS)[number];

export const VEHICLE_FUEL_LABELS: Record<VehicleFuel, string> = {
  flex: 'Flex',
  gasoline: 'Gasolina',
  ethanol: 'Etanol',
  diesel: 'Diesel',
  electric: 'Elétrico',
  hybrid: 'Híbrido',
  other: 'Outro',
};

/** Chassi (VIN): 17 caracteres, letras e números, sem I, O e Q. */
export const CHASSIS_PATTERN = /^[A-HJ-NPR-Z0-9]{17}$/;

/** Placa antiga (ABC1234) ou Mercosul (ABC1D23), sem hífen. */
export const PLATE_PATTERN = /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/;

export function normalizeChassis(value: string): string {
  return value.replace(/[\s.-]/g, '').toUpperCase();
}

export function normalizePlate(value: string): string {
  return value.replace(/[\s-]/g, '').toUpperCase();
}

/** "ABC1234" → "ABC-1234"; Mercosul fica sem hífen ("ABC1D23"). */
export function formatPlate(plate: string): string {
  return /^[A-Z]{3}[0-9]{4}$/.test(plate) ? `${plate.slice(0, 3)}-${plate.slice(3)}` : plate;
}

export const MIN_VEHICLE_YEAR = 1900;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: `Máximo de ${max} caracteres` })
    .transform((v) => (v === '' ? null : v))
    .nullish()
    .transform((v) => v ?? null);

const requiredText = (max: number, message: string) =>
  z
    .string({ error: message })
    .trim()
    .min(1, { error: message })
    .max(max, { error: `Máximo de ${max} caracteres` });

/** Ano vindo de input (texto) ou JSON (número). O limite superior é conferido no schema. */
const year = (message: string) =>
  z.coerce
    .number<string | number>({ error: message })
    .int({ error: message })
    .min(MIN_VEHICLE_YEAR, { error: message });

export const vehicleInputSchema = z
  .object({
    category: z.enum(VEHICLE_CATEGORIES, { error: 'Escolha carro ou moto' }),
    chassis: z
      .string({ error: 'Informe o chassi' })
      .transform(normalizeChassis)
      .pipe(
        z
          .string()
          .min(1, { error: 'Informe o chassi', abort: true })
          .regex(CHASSIS_PATTERN, { error: 'Chassi deve ter 17 letras e números (sem I, O e Q)' }),
      ),
    renavam: z
      .string()
      .transform(normalizeRenavam)
      .refine((v) => v === '' || isValidRenavam(v), { error: 'RENAVAM inválido' })
      .transform((v) => (v === '' ? null : v))
      .nullish()
      .transform((v) => v ?? null),
    plate: z
      .string()
      .transform(normalizePlate)
      .refine((v) => v === '' || PLATE_PATTERN.test(v), {
        error: 'Placa inválida (ABC1234 ou ABC1D23)',
      })
      .transform((v) => (v === '' ? null : v))
      .nullish()
      .transform((v) => v ?? null),
    brand: requiredText(60, 'Informe a marca'),
    model: requiredText(80, 'Informe o modelo'),
    version: optionalText(120),
    manufactureYear: year('Ano de fabricação inválido'),
    modelYear: year('Ano do modelo inválido'),
    color: optionalText(40),
    fuel: z
      .union([z.literal(''), z.enum(VEHICLE_FUELS, { error: 'Combustível inválido' })])
      .nullish()
      .transform((v) => (v ? v : null)),
    notes: optionalText(2000),
  })
  .superRefine((v, ctx) => {
    const maxYear = new Date().getFullYear() + 1;
    if (v.manufactureYear > maxYear) {
      ctx.addIssue({
        code: 'custom',
        path: ['manufactureYear'],
        message: 'Ano de fabricação inválido',
      });
    }
    if (v.modelYear !== v.manufactureYear && v.modelYear !== v.manufactureYear + 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['modelYear'],
        message: 'Ano do modelo deve ser o de fabricação ou o seguinte',
      });
    }
  });

/** Valores do formulário (antes da validação). */
export type VehicleFormValues = z.input<typeof vehicleInputSchema>;
export type VehicleInput = z.infer<typeof vehicleInputSchema>;

export interface VehicleResponse {
  id: string;
  category: VehicleCategory;
  chassis: string;
  renavam: string | null;
  plate: string | null;
  brand: string;
  model: string;
  version: string | null;
  manufactureYear: number;
  modelYear: number;
  color: string | null;
  fuel: VehicleFuel | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VehicleListResponse {
  items: VehicleResponse[];
  total: number;
  page: number;
  pageSize: number;
}

export const VEHICLES_PAGE_SIZE = 20;
