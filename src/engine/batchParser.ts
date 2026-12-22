import type { Parcel, ParcelCategory } from '../types/calculator';
import { parseDateToken, parseMoney } from '../utils/parse';

export interface BatchSeriesOptions {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  frequencyMonths: number; // 1 = mensal, 2 = bimestral, 3 = trimestral, 6 = semestral, 12 = anual
  amount: number;
  descriptionTemplate: string; // ex.: "Aluguel {MM/AAAA}"
  category: ParcelCategory;
  regimeId: string;
  includeThirteenth: boolean;
  annualAdjustmentPercent: number;
}

/** Máximo de parcelas periódicas geradas de uma vez (o 13º não conta) */
export const MAX_BATCH = 1200;

export function generateBatchSeries(opts: BatchSeriesOptions): Parcel[] {
  const startParts = opts.startDate.split('-').map(Number);
  const endParts = opts.endDate.split('-').map(Number);
  if (startParts.length !== 3 || endParts.length !== 3) return [];

  const [sy, sm, sd] = startParts;
  const [ey, em, ed] = endParts;
  const endStr = `${ey}-${String(em).padStart(2, '0')}-${String(ed).padStart(2, '0')}`;

  /** Valor vigente na competência, com o reajuste anual contado da data inicial */
  const valueAt = (y: number, m: number) => {
    const years = Math.floor(((y - sy) * 12 + (m - sm)) / 12);
    const factor = opts.annualAdjustmentPercent > 0 ? Math.pow(1 + opts.annualAdjustmentPercent / 100, years) : 1;
    return Math.round(opts.amount * factor * 100) / 100;
  };

  const parcels: Parcel[] = [];
  let cy = sy;
  let cm = sm;
  let count = 1;

  while (cy < ey || (cy === ey && cm <= em)) {
    const dim = new Date(cy, cm, 0).getDate();
    const day = Math.min(sd, dim);
    const dateStr = `${cy}-${String(cm).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (dateStr > endStr) break;

    const val = valueAt(cy, cm);
    const mmAAAA = `${String(cm).padStart(2, '0')}/${cy}`;
    const desc = (opts.descriptionTemplate || 'Parcela {MM/AAAA}')
      .replace(/\{MM\/AAAA\}/gi, mmAAAA)
      .replace(/\{N\}/gi, String(count));

    parcels.push({
      id: `p-${Date.now()}-${count}-${Math.random().toString(36).slice(2, 6)}`,
      description: desc,
      category: opts.category,
      date: dateStr,
      amount: val,
      regimeId: opts.regimeId,
    });
    count += 1;

    cm += Math.max(1, opts.frequencyMonths);
    while (cm > 12) {
      cm -= 12;
      cy += 1;
    }
    if (parcels.length >= MAX_BATCH) break; // proteção contra série excessiva
  }

  // 13º: uma parcela por ano, em 20/12, dentro do intervalo pedido (qualquer que seja a periodicidade)
  if (opts.includeThirteenth && parcels.length > 0) {
    const limit = parcels.length >= MAX_BATCH ? parcels[parcels.length - 1].date : endStr;
    for (let y = sy; y <= ey; y++) {
      const date = `${y}-12-20`;
      if (date < opts.startDate || date > limit) continue;
      parcels.push({
        id: `p-${Date.now()}-13-${y}-${Math.random().toString(36).slice(2, 6)}`,
        description: `13º / Parcela extra (${y})`,
        category: opts.category,
        date,
        amount: valueAt(y, 12),
        regimeId: opts.regimeId,
      });
    }
    parcels.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }

  return parcels;
}

export interface ParsedPasteRow {
  date: string;
  amount: number;
  description: string;
  category: ParcelCategory;
}

const unquote = (c: string) => c.trim().replace(/^"([\s\S]*)"$/, '$1').replace(/""/g, '"').trim();

/** Valor monetário no início do trecho, seguido do fim ou de um separador */
const MONEY_HEAD =
  /^((?:R\$\s*)?[-−–(]?\s*(?:R\$\s*)?(?:\d{1,3}(?:,\d{3})+\.\d{1,2}|\d[\d.]*(?:,\d{1,2})?)(?!\d)\)?-?)(?:\s*[,\s]\s*(.*))?$/i;

/**
 * Separa data, valor e descrição. Sem TAB nem ponto e vírgula, a vírgula pode ser separador ou
 * decimal ("01/01/2023, R$ 1.234,56, aluguel"): procura-se uma data válida seguida de um valor inteiro.
 */
function splitPasteLine(line: string): string[] {
  if (line.includes('\t')) return line.split('\t').map(unquote);
  if (line.includes(';')) return line.split(';').map(unquote);
  if (line.includes('"')) {
    return (line.match(/(?:"(?:[^"]|"")*"|[^,"])+|(?<=,)(?=,|$)/g) || [line]).map(unquote);
  }
  for (const m of line.matchAll(/[,\s]+/g)) {
    const head = line.slice(0, m.index);
    if (!parseDateToken(head)) continue;
    const money = MONEY_HEAD.exec(line.slice(m.index + m[0].length));
    if (money) return [head, money[1], money[2] || ''];
  }
  return line.split(/,(?=\s*(?:R\$|\d))/);
}

export function parseSpreadsheetPaste(
  text: string,
  defaultCategory: ParcelCategory
): { rows: ParsedPasteRow[]; errors: string[] } {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const rows: ParsedPasteRow[] = [];
  const errors: string[] = [];

  lines.forEach((line, idx) => {
    const cols = splitPasteLine(line);

    if (cols.length < 2) {
      if (!/\d/.test(line)) return; // cabeçalho ou título
      errors.push(`Linha ${idx + 1}: informe ao menos Data e Valor separados por TAB ou ponto e vírgula.`);
      return;
    }

    const date = parseDateToken(cols[0]);
    const amount = parseMoney(cols[1]);
    if (!date) {
      // Pula cabeçalhos e linhas de título
      if (/data|venc|compet|per[ií]odo|m[eê]s/i.test(cols[0]) || !/\d/.test(cols[0])) return;
      errors.push(`Linha ${idx + 1}: data inválida ("${cols[0]}"). Use DD/MM/AAAA, MM/AAAA ou jan/2023.`);
      return;
    }
    if (amount === null) {
      errors.push(`Linha ${idx + 1}: valor inválido ("${cols[1]}").`);
      return;
    }

    const desc = (cols[2] || `Parcela ${date.slice(5, 7)}/${date.slice(0, 4)}`).trim();
    const cat: ParcelCategory = amount < 0 ? 'ABATIMENTO' : defaultCategory;
    rows.push({
      date,
      amount: Math.abs(amount),
      description: desc,
      category: cat,
    });
  });

  return { rows, errors };
}
