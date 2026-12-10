import { useQueries } from '@tanstack/react-query';
import { api } from './client';

/**
 * Total de cada aba de uma lista (sem busca, primeira página). Usa a mesma chave da própria
 * lista, então a aba aberta não faz requisição extra. Falha ou carregamento = sem número.
 */
export function useListTotals<F extends string>(
  resource: 'stock' | 'sales',
  filters: readonly F[],
): Partial<Record<F, number>> {
  const results = useQueries({
    queries: filters.map((status) => ({
      queryKey: [resource, { status, q: '', page: 1 }],
      queryFn: () =>
        api<{ total: number }>(`/${resource}?${new URLSearchParams({ status, q: '', page: '1' })}`),
      staleTime: 30_000,
    })),
  });
  const totals: Partial<Record<F, number>> = {};
  filters.forEach((f, i) => {
    const total = results[i]?.data?.total;
    if (total !== undefined) totals[f] = total;
  });
  return totals;
}
