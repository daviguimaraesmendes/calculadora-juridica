/**
 * Padrões monetários brasileiros. `factor` = quantas unidades da moeda anterior valem uma
 * unidade da nova moeda na data de transição.
 */
export const CURRENCY_TRANSITIONS: Array<{ from: string; symbol: string; name: string; factor: number }> = [
  { from: '1942-11-01', symbol: 'Cr$', name: 'Cruzeiro', factor: 1000 },
  { from: '1967-02-13', symbol: 'NCr$', name: 'Cruzeiro Novo', factor: 1000 },
  { from: '1970-05-15', symbol: 'Cr$', name: 'Cruzeiro', factor: 1 },
  { from: '1986-02-28', symbol: 'Cz$', name: 'Cruzado', factor: 1000 },
  { from: '1989-01-16', symbol: 'NCz$', name: 'Cruzado Novo', factor: 1000 },
  { from: '1990-03-16', symbol: 'Cr$', name: 'Cruzeiro', factor: 1 },
  { from: '1993-08-01', symbol: 'CR$', name: 'Cruzeiro Real', factor: 1000 },
  { from: '1994-07-01', symbol: 'R$', name: 'Real', factor: 2750 },
];

export const REAL_START = '1994-07-01';

export function currencyAt(date: string): { symbol: string; name: string } {
  let cur = { symbol: 'Rs', name: 'Réis' };
  for (const t of CURRENCY_TRANSITIONS) {
    if (date >= t.from) cur = { symbol: t.symbol, name: t.name };
  }
  return cur;
}

/** Divisor para converter um valor expresso na moeda de `date` para Real. */
export function divisorToReal(date: string): number {
  let div = 1;
  for (const t of CURRENCY_TRANSITIONS) {
    if (t.from > date) div *= t.factor;
  }
  return div;
}
