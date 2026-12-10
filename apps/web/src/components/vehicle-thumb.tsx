import { VEHICLE_CATEGORY_LABELS, type VehicleCategory } from '@notamotors/shared';
import { CarIcon, MotoIcon } from './icons';

/** Ícone de carro ou moto no começo das linhas de lista (o tipo vai para o leitor de tela). */
export function VehicleThumb({ category }: { category: VehicleCategory }) {
  const Icon = category === 'motorcycle' ? MotoIcon : CarIcon;
  return (
    <span className={`list-thumb ${category}`}>
      <Icon width={22} height={22} />
      <span className="sr-only">{VEHICLE_CATEGORY_LABELS[category]}</span>
    </span>
  );
}
