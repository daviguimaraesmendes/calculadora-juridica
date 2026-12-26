import { findDatesInText, findMoneyInText, findPercentsInText, parseDateToken, parseMoney, parsePercent } from '../utils/parse';

export type Cell = string | number | boolean | Date | null;

export interface SourceTable {
  name: string;
  rows: Cell[][];
}

export interface ImportSource {
  kind: 'SPREADSHEET' | 'PDF';
  fileName: string;
  tables: SourceTable[];
  /** Linhas de texto integrais (PDF), para o modo linha a linha */
  lines?: string[];
  warning?: string;
}

const SPREADSHEET_EXT = /\.(xlsx|xlsm|xls|ods|csv|tsv|txt)$/i;

export function isSupportedImportFile(name: string): boolean {
  return SPREADSHEET_EXT.test(name) || /\.(pdf|pjc)$/i.test(name);
}

export async function readImportFile(file: File): Promise<ImportSource> {
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') return readPdf(file);
  if (/\.pjc$/i.test(file.name)) return readPjc(file);
  if (SPREADSHEET_EXT.test(file.name)) return readSpreadsheet(file);
  throw new Error('Formato não suportado. Use .xlsx, .xls, .ods, .csv, .pdf ou .PJC.');
}

/** Verbas de um arquivo do PJe-Calc, uma linha por mês. */
async function readPjc(file: File): Promise<ImportSource> {
  const { lerPjc } = await import('../trabalhista/pjcLeitura');
  const { parcelasDoPjc } = await import('../trabalhista/pjcPassagem');
  const { calc } = await lerPjc(file);
  const rows: Cell[][] = [['Vencimento', 'Valor', 'Verba'], ...parcelasDoPjc(calc).map((p) => [p.data.split('-').reverse().join('/'), p.valor, p.descricao])];
  return {
    kind: 'SPREADSHEET',
    fileName: file.name,
    tables: [{ name: 'Verbas', rows }],
    warning:
      `Cada verba entra com vencimento no dia 1º do mês seguinte ao da competência, como no PJe-Calc.${calc.contrato.ajuizamento ? ` O ajuizamento no arquivo é ${calc.contrato.ajuizamento.split('-').reverse().join('/')}.` : ''} ` +
      `${calc.fazendaPublica ? 'O arquivo usa os critérios da Fazenda Pública: monte o regime na aba dos critérios.' : 'Os critérios de correção e juros do arquivo não são lidos.'}`,
  };
}

async function readSpreadsheet(file: File): Promise<ImportSource> {
  const XLSX = await import('xlsx');
  const buf = await file.arrayBuffer();
  // Texto (CSV/TSV): as células ficam como texto e são lidas pelas regras brasileiras. A leitura
  // automática da biblioteca é americana (10/01/2023 viraria 1º de outubro; 1.234,56 viraria 1,23456).
  const wb = /\.(csv|tsv|txt)$/i.test(file.name)
    ? XLSX.read(decodeText(buf), { type: 'string', raw: true, dense: true })
    : XLSX.read(buf, { type: 'array', cellDates: true, dense: true });
  const tables: SourceTable[] = wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const rows = XLSX.utils.sheet_to_json<Cell[]>(ws, {
      header: 1,
      raw: true,
      defval: null,
      blankrows: false,
    });
    return { name, rows: rows.filter((r) => r.some((c) => c !== null && String(c).trim() !== '')) };
  });
  return { kind: 'SPREADSHEET', fileName: file.name, tables: tables.filter((t) => t.rows.length > 0) };
}

/** UTF-8 (com ou sem BOM), UTF-16 com BOM ou, se os bytes não forem UTF-8 válido, Windows-1252. */
export function decodeText(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

interface PdfItem {
  str: string;
  x: number;
  y: number;
  w: number;
}

async function openPdf(file: File) {
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const data = new Uint8Array(await file.arrayBuffer());
  return pdfjs.getDocument({ data, isEvalSupported: false }).promise;
}

/** Linhas de uma página, com as células separadas pelos espaços horizontais do PDF. */
async function pageRows(page: {
  getTextContent: () => Promise<{ items: unknown[] }>;
  getViewport: (o: { scale: number }) => { transform: number[] };
}) {
  const content = await page.getTextContent();
  // Página girada: a posição precisa ser a da tela, e não a do arquivo
  const [a, b, c, d, e, f] = page.getViewport({ scale: 1 }).transform;
  const items: PdfItem[] = [];
  let chars = 0;
  for (const it of content.items as Array<{ str?: string; transform?: number[]; width?: number }>) {
    if (!it.str || !it.transform || !it.str.trim()) continue;
    const [px, py] = it.transform.slice(4);
    items.push({ str: it.str, x: a * px + c * py + e, y: -(b * px + d * py + f), w: it.width || 0 });
    chars += it.str.length;
  }
  // Agrupa por linha (mesma coordenada vertical, com tolerância)
  items.sort((a, b) => b.y - a.y || a.x - b.x);
  const grouped: PdfItem[][] = [];
  for (const it of items) {
    const last = grouped[grouped.length - 1];
    if (last && Math.abs(last[0].y - it.y) <= 3) last.push(it);
    else grouped.push([it]);
  }
  const rows: string[][] = [];
  for (const g of grouped) {
    g.sort((a, b) => a.x - b.x);
    const cells: string[] = [];
    let cur = '';
    let lastEnd = -Infinity;
    for (const it of g) {
      const gap = it.x - lastEnd;
      if (cur && gap > 6) {
        cells.push(cur.trim());
        cur = it.str;
      } else {
        cur += (cur && gap > 1.5 ? ' ' : '') + it.str;
      }
      lastEnd = it.x + it.w;
    }
    if (cur.trim()) cells.push(cur.trim());
    rows.push(cells);
  }
  return { rows, chars };
}

async function readPdf(file: File): Promise<ImportSource> {
  const doc = await openPdf(file);
  const rows: Cell[][] = [];
  const lines: string[] = [];
  let chars = 0;
  for (let pageNo = 1; pageNo <= doc.numPages; pageNo++) {
    const page = await doc.getPage(pageNo);
    const r = await pageRows(page);
    chars += r.chars;
    for (const cells of r.rows) {
      rows.push(cells);
      lines.push(cells.join('  '));
    }
  }
  await doc.destroy();
  const warning =
    chars < 20
      ? 'O PDF não tem camada de texto (provavelmente digitalizado). Aplique OCR antes de importar.'
      : undefined;
  return { kind: 'PDF', fileName: file.name, tables: [{ name: 'PDF', rows }], lines, warning };
}

/** Texto de cada página de um PDF (para o preenchimento com IA). */
export interface PdfPageText {
  /** Arquivo de origem */
  fileName: string;
  /** Número da página no arquivo (1, 2, ...) */
  page: number;
  text: string;
}

export async function readPdfPages(
  file: File,
  onProgress?: (done: number, total: number) => void
): Promise<PdfPageText[]> {
  const doc = await openPdf(file);
  const out: PdfPageText[] = [];
  for (let pageNo = 1; pageNo <= doc.numPages; pageNo++) {
    const page = await doc.getPage(pageNo);
    const r = await pageRows(page);
    out.push({ fileName: file.name, page: pageNo, text: r.rows.map((c) => c.join('  ')).join('\n') });
    onProgress?.(pageNo, doc.numPages);
  }
  await doc.destroy();
  return out;
}

// ---------------------------------------------------------------------------
// Mapeamento de colunas
// ---------------------------------------------------------------------------

export interface ColumnMapping {
  headerRow: number; // índice da linha de cabeçalho (-1 = sem cabeçalho)
  dateCol: number;
  valueCol: number;
  descCol: number; // -1 = sem descrição
}

function cellText(c: Cell): string {
  if (c === null || c === undefined) return '';
  if (c instanceof Date) return parseDateToken(c) || '';
  return String(c).trim();
}

export function columnCount(rows: Cell[][]): number {
  return rows.reduce((m, r) => Math.max(m, r.length), 0);
}

export function columnLabel(rows: Cell[][], headerRow: number, col: number): string {
  const letter = colLetter(col);
  const h = headerRow >= 0 ? cellText(rows[headerRow]?.[col] ?? null) : '';
  return h ? `${letter} – ${h.slice(0, 40)}` : `Coluna ${letter}`;
}

function colLetter(i: number): string {
  let s = '';
  let n = i + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Detecta cabeçalho e colunas de data, valor e descrição pela densidade de conteúdo. */
export function autoDetectMapping(rows: Cell[][], valueKind: 'MONEY' | 'PERCENT' = 'MONEY'): ColumnMapping {
  const ncol = columnCount(rows);
  const sample = rows.slice(0, 400);
  const dateScore = new Array(ncol).fill(0);
  const valueScore = new Array(ncol).fill(0);
  const textScore = new Array(ncol).fill(0);
  const serialScore = new Array(ncol).fill(0);
  for (const r of sample) {
    for (let c = 0; c < ncol; c++) {
      const v = r[c] ?? null;
      if (v === null || cellText(v) === '') continue;
      if (typeof v === 'number') {
        // Datas formatadas já chegam como Date: um número solto (ex.: 1500) é valor, não número serial
        valueScore[c] += 1;
        if (Number.isInteger(v) && v >= 20000 && v < 80000) serialScore[c] += 1;
      } else if (parseDateToken(v)) dateScore[c] += 1;
      else if ((valueKind === 'MONEY' ? parseMoney(v) : parsePercent(v)) !== null) valueScore[c] += 1;
      else if (typeof v === 'string' && /[a-zà-ú]{3,}/i.test(v)) textScore[c] += 1;
    }
  }
  const argmax = (arr: number[], exclude: number[] = []) => {
    let best = -1;
    let bestV = 0;
    arr.forEach((v, i) => {
      if (!exclude.includes(i) && v > bestV) {
        best = i;
        bestV = v;
      }
    });
    return best;
  };
  let dateCol = argmax(dateScore);
  // Sem nenhuma coluna de data reconhecida, aceita a de números seriais do Excel sem formatação
  if (dateCol < 0) dateCol = argmax(serialScore);
  const headerRow = findHeaderRow(sample, dateCol);

  // Coluna de valor: prioriza cabeçalhos típicos ("valor", "original", "principal", "devido")
  let valueCol = -1;
  if (headerRow >= 0) {
    const header = rows[headerRow].map(cellText).map((h) => h.toLowerCase());
    const prefer = valueKind === 'MONEY'
      ? ['valor original', 'valor devido', 'valor histórico', 'valor nominal', 'principal', 'valor', 'devido']
      : ['variação', 'var.', 'taxa', '%', 'índice', 'indice'];
    for (const p of prefer) {
      const idx = header.findIndex((h, i) => i !== dateCol && h.includes(p) && valueScore[i] > 0);
      if (idx >= 0) {
        valueCol = idx;
        break;
      }
    }
  }
  if (valueCol < 0) valueCol = argmax(valueScore, [dateCol]);
  const descCol = argmax(textScore, [dateCol, valueCol]);
  return { headerRow, dateCol, valueCol, descCol };
}

function findHeaderRow(rows: Cell[][], dateCol: number): number {
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const r = rows[i];
    const text = r.map(cellText).join(' ').toLowerCase();
    const hasKeyword = /(data|venc|compet|per[ií]odo|m[eê]s|valor|descri|hist[oó]rico)/.test(text);
    const hasDate = dateCol >= 0 && parseDateToken(r[dateCol] ?? null);
    if (hasKeyword && !hasDate) return i;
    if (hasDate) return i - 1 >= 0 && !parseDateToken(rows[i - 1]?.[dateCol] ?? null) ? i - 1 : -1;
  }
  return -1;
}

const TOTAL_ROW = /\b(total|subtotal|soma|somat[óo]rio|saldo final|resumo)\b/i;

export interface ImportedRow {
  date: string;
  value: number;
  description: string;
  sourceIndex: number;
}

export interface ImportOutcome {
  rows: ImportedRow[];
  skipped: Array<{ index: number; reason: string; text: string }>;
}

export function extractRows(
  rows: Cell[][],
  mapping: ColumnMapping,
  opts: { valueKind: 'MONEY' | 'PERCENT'; skipTotals: boolean }
): ImportOutcome {
  const out: ImportedRow[] = [];
  const skipped: ImportOutcome['skipped'] = [];
  rows.forEach((r, i) => {
    if (i <= mapping.headerRow) return;
    const text = r.map(cellText).filter(Boolean).join(' | ');
    if (!text) return;
    if (opts.skipTotals && TOTAL_ROW.test(text)) {
      skipped.push({ index: i, reason: 'linha de total', text });
      return;
    }
    const date = mapping.dateCol >= 0 ? parseDateToken(r[mapping.dateCol] ?? null) : null;
    if (!date) {
      skipped.push({ index: i, reason: 'sem data válida', text });
      return;
    }
    const raw = mapping.valueCol >= 0 ? r[mapping.valueCol] ?? null : null;
    const value = opts.valueKind === 'MONEY' ? parseMoney(raw) : parsePercent(raw);
    if (value === null) {
      skipped.push({ index: i, reason: 'sem valor numérico', text });
      return;
    }
    const description = mapping.descCol >= 0 ? cellText(r[mapping.descCol] ?? null) : '';
    out.push({ date, value, description, sourceIndex: i });
  });
  return { rows: out, skipped };
}

/**
 * Modo linha a linha (PDF): em cada linha, pega a primeira data e o n-ésimo valor monetário
 * (1 = primeiro, -1 = último). Útil quando o PDF não preserva colunas.
 */
export function extractFromLines(
  lines: string[],
  opts: { valueOrdinal: number; skipTotals: boolean; valueKind?: 'MONEY' | 'PERCENT' }
): ImportOutcome {
  const out: ImportedRow[] = [];
  const skipped: ImportOutcome['skipped'] = [];
  lines.forEach((line, i) => {
    const text = line.trim();
    if (!text) return;
    const dates = findDatesInText(text);
    if (dates.length === 0) return; // linhas sem data são texto corrido do laudo
    if (opts.skipTotals && TOTAL_ROW.test(text)) {
      skipped.push({ index: i, reason: 'linha de total', text });
      return;
    }
    const values =
      opts.valueKind === 'PERCENT'
        ? findPercentsInText(text.replace(/\b\d{1,2}[/.\-](?:\d{1,2}[/.\-])?\d{2,4}\b/g, ' '))
        : findMoneyInText(text);
    if (values.length === 0) {
      skipped.push({ index: i, reason: opts.valueKind === 'PERCENT' ? 'sem percentual' : 'sem valor monetário', text });
      return;
    }
    const idx = opts.valueOrdinal > 0 ? opts.valueOrdinal - 1 : values.length + opts.valueOrdinal;
    const value = values[Math.min(Math.max(idx, 0), values.length - 1)];
    const description = text
      .replace(/\b\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}\b/g, '')
      .replace(/(?:R\$\s*)?-?\d{1,3}(?:\.\d{3})*,\d{2}/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim()
      .slice(0, 120);
    out.push({ date: dates[0], value, description, sourceIndex: i });
  });
  return { rows: out, skipped };
}

/** Converte número-índice acumulado em variação mensal (%). */
export function indexNumbersToRates(points: Array<{ ym: string; value: number }>): Record<string, number> {
  const sorted = [...points].sort((a, b) => a.ym.localeCompare(b.ym));
  const out: Record<string, number> = {};
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1].value;
    if (prev) out[sorted[i].ym] = Number(((sorted[i].value / prev - 1) * 100).toFixed(6));
  }
  return out;
}
