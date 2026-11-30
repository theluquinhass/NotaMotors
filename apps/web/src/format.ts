/** "2026-11-21" → "21/11/2026" (sem passar por Date, para não mudar o dia pelo fuso). */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** Data e hora no fuso de São Paulo: "21/11/2026 14:05". */
export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  })
    .format(new Date(iso))
    .replace(',', '');
}

/** Dia de hoje (AAAA-MM-DD) no relógio do navegador: só para sugerir valor no formulário. */
export function todayIso(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** "52060433…1615" → "5206 0433 … 1615" */
export function formatNfeKey(key: string): string {
  return key.replace(/(\d{4})(?=\d)/g, '$1 ');
}

/** 52000 → "52.000 km" */
export function formatKm(km: number): string {
  return `${new Intl.NumberFormat('pt-BR').format(km)} km`;
}
