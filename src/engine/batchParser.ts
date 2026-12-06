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

export function generateBatchSeries(opts: BatchSeriesOptions): Parcel[] {
  const startParts = opts.startDate.split('-').map(Number);
  const endParts = opts.endDate.split('-').map(Number);
  if (startParts.length !== 3 || endParts.length !== 3) return [];

  const [sy, sm, sd] = startParts;
  const [ey, em, ed] = endParts;
  const endStr = `${ey}-${String(em).padStart(2, '0')}-${String(ed).padStart(2, '0')}`;

  const parcels: Parcel[] = [];
  let cy = sy;
  let cm = sm;
  let count = 1;

  while (cy < ey || (cy === ey && cm <= em)) {
    const dim = new Date(cy, cm, 0).getDate();
    const day = Math.min(sd, dim);
    const dateStr = `${cy}-${String(cm).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (dateStr > endStr) break;

    const yearsElapsed = Math.floor(((cy - sy) * 12 + (cm - sm)) / 12);
    const factor =
      opts.annualAdjustmentPercent > 0
        ? Math.pow(1 + opts.annualAdjustmentPercent / 100, yearsElapsed)
        : 1;
    const val = Math.round(opts.amount * factor * 100) / 100;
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

    const thirteenthDate = `${cy}-12-20`;
    if (opts.includeThirteenth && cm === 12 && thirteenthDate <= endStr) {
      parcels.push({
        id: `p-${Date.now()}-${count}-13-${Math.random().toString(36).slice(2, 6)}`,
        description: `13º / Parcela extra (${cy})`,
        category: opts.category,
        date: thirteenthDate,
        amount: val,
        regimeId: opts.regimeId,
      });
      count += 1;
    }

    cm += Math.max(1, opts.frequencyMonths);
    while (cm > 12) {
      cm -= 12;
      cy += 1;
    }
    if (parcels.length >= 600) break; // proteção contra série excessiva
  }

  return parcels;
}

export interface ParsedPasteRow {
  date: string;
  amount: number;
  description: string;
  category: ParcelCategory;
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
    const cols = line.includes('\t')
      ? line.split('\t')
      : line.includes(';')
      ? line.split(';')
      : line.split(/,(?=\s*(?:R\$|\d|["']))/);

    if (cols.length < 2) {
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
