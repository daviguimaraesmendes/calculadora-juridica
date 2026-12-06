import type { CustomSeries, IndicesDatabase } from '../types/calculator';

export const CUSTOM_PREFIX = 'custom:';

/** Rótulos de reserva quando a base ainda não carregou */
const FALLBACK_LABELS: Record<string, string> = {
  NONE: 'Sem correção',
  FIXED: 'Taxa fixa',
  FIXED_MONTHLY: 'Taxa fixa (% a.m.)',
  FIXED_ANNUAL: 'Taxa fixa (% a.a.)',
  IPCA: 'IPCA (IBGE)',
  IPCA_E: 'IPCA-E (IBGE)',
  IPCA_15: 'IPCA-15 (IBGE)',
  INPC: 'INPC (IBGE)',
  IGPM: 'IGP-M (FGV)',
  IGPDI: 'IGP-DI (FGV)',
  IGP10: 'IGP-10 (FGV)',
  IPC_BR: 'IPC-Br (FGV)',
  IPC_FIPE: 'IPC-Fipe',
  INCC: 'INCC-DI (FGV)',
  INCC_M: 'INCC-M (FGV)',
  TR: 'TR (BCB)',
  SELIC: 'SELIC (englobada)',
  CDI: 'CDI (BCB)',
  TAXA_LEGAL: 'Taxa Legal (Lei 14.905/2024)',
  POUPANCA: 'Poupança – somente juros',
  POUPANCA_RENT: 'Poupança – rentabilidade total',
};

export interface SeriesContext {
  db: IndicesDatabase | null;
  custom: Map<string, CustomSeries>;
}

export function makeSeriesContext(
  db: IndicesDatabase | null,
  customSeries: CustomSeries[] | undefined
): SeriesContext {
  const custom = new Map<string, CustomSeries>();
  for (const s of customSeries || []) custom.set(s.id, s);
  return { db, custom };
}

export function isCustomKey(key: string): boolean {
  return key.startsWith(CUSTOM_PREFIX);
}

export function customKey(id: string): string {
  return `${CUSTOM_PREFIX}${id}`;
}

export function seriesLabel(key: string, ctx: SeriesContext): string {
  if (isCustomKey(key)) {
    const s = ctx.custom.get(key.slice(CUSTOM_PREFIX.length));
    return s ? `${s.name} (personalizado)` : 'Série personalizada removida';
  }
  return ctx.db?.meta?.[key]?.name || FALLBACK_LABELS[key] || key;
}

/** Retorna a taxa mensal (%) da série na competência, ou missing = true se não houver valor. */
export function getSeriesRate(
  key: string,
  ym: string,
  ctx: SeriesContext
): { rate: number; missing: boolean } {
  if (!key || key === 'NONE') return { rate: 0, missing: false };
  let serie: Record<string, number> | undefined;
  if (isCustomKey(key)) {
    serie = ctx.custom.get(key.slice(CUSTOM_PREFIX.length))?.values;
  } else {
    serie = ctx.db?.series?.[key];
  }
  if (!serie) return { rate: 0, missing: true };
  const v = serie[ym];
  if (typeof v === 'number' && Number.isFinite(v)) return { rate: v, missing: false };
  return { rate: 0, missing: true };
}

export interface SeriesOption {
  value: string;
  label: string;
  group: string;
}

/** Lista de opções para seletores: séries oficiais (agrupadas) + personalizadas. */
export function listSeriesOptions(
  ctx: SeriesContext,
  kinds: Array<'correction' | 'interest' | 'selic'>
): SeriesOption[] {
  const out: SeriesOption[] = [];
  const meta = ctx.db?.meta || {};
  const keys = Object.keys(meta).length > 0 ? Object.keys(meta) : Object.keys(FALLBACK_LABELS).filter(
    (k) => !['NONE', 'FIXED', 'FIXED_MONTHLY', 'FIXED_ANNUAL'].includes(k)
  );
  for (const k of keys) {
    const m = meta[k];
    const kind = m?.kind || 'correction';
    if (!kinds.includes(kind)) continue;
    const range = m?.firstMonth ? ` – ${fmtYM(m.firstMonth)} a ${fmtYM(m.lastMonth || '')}` : '';
    out.push({
      value: k,
      label: `${m?.name || FALLBACK_LABELS[k] || k}${range}`,
      group: m?.group || 'Séries oficiais',
    });
  }
  for (const s of ctx.custom.values()) {
    const months = Object.keys(s.values).sort();
    const range = months.length ? ` – ${fmtYM(months[0])} a ${fmtYM(months[months.length - 1])}` : ' – vazia';
    out.push({ value: customKey(s.id), label: `${s.name}${range}`, group: 'Séries personalizadas' });
  }
  return out;
}

function fmtYM(ym: string): string {
  if (!ym || !ym.includes('-')) return ym;
  const [y, m] = ym.split('-');
  return `${m}/${y}`;
}

export function groupOptions(options: SeriesOption[]): Array<[string, SeriesOption[]]> {
  const map = new Map<string, SeriesOption[]>();
  for (const o of options) {
    if (!map.has(o.group)) map.set(o.group, []);
    map.get(o.group)!.push(o);
  }
  return Array.from(map.entries());
}
