import { STOCK_STATUS_LABELS, type StockStatus } from '@notamotors/shared';

export function StatusBadge({ status }: { status: StockStatus }) {
  return <span className={`badge ${status}`}>{STOCK_STATUS_LABELS[status]}</span>;
}
