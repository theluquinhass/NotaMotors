import { SALE_STATUS_LABELS, type SaleStatus } from '@notamotors/shared';

const CLASS: Record<SaleStatus, string> = {
  draft: 'reserved',
  confirmed: 'available',
  cancelled: 'sold',
};

export function SaleStatusBadge({ status }: { status: SaleStatus }) {
  return <span className={`badge ${CLASS[status]}`}>{SALE_STATUS_LABELS[status]}</span>;
}
