/**
 * Interpreta valores monetários em formato brasileiro ou internacional:
 * "1.234,56", "1234,56", "1,234.56", "1234.56", "R$ 1.500", "(1.000,00)", "-1.000,00", "1.000,00-".
 * Retorna null se não for número.
 */
export function parseMoney(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (raw === null || raw === undefined) return null;
  let s = String(raw).trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/R\$|BRL|Cr\$|CR\$|NCz\$|Cz\$|NCr\$/gi, '').replace(/[\s ]/g, '');
  if (s.endsWith('-')) {
    negative = true;
    s = s.slice(0, -1);
  }
  if (/^[-−–]/.test(s)) {
    negative = !negative;
    s = s.slice(1);
  }
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;

  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  let normalized: string;
  if (lastComma >= 0 && lastDot >= 0) {
    // O separador que aparece por último é o decimal
    normalized =
      lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma >= 0) {
    // "1,234,567" (milhar internacional) vs "1234,56" (decimal brasileiro)
    normalized = s.split(',').length > 2 ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (lastDot >= 0) {
    const parts = s.split('.');
    // "1.234.567" ou "1.500" com grupo de 3 dígitos = milhar brasileiro
    // ("0.125" e "1234.567" são decimais: grupo de milhar não começa com zero nem tem 4 dígitos)
    const looksThousands =
      parts.length > 2 || (parts[1].length === 3 && parts[0].length <= 3 && !/^0*$/.test(parts[0]));
    normalized = looksThousands ? s.replace(/\./g, '') : s;
  } else {
    normalized = s;
  }
  const v = Number(normalized);
  if (!Number.isFinite(v)) return null;
  return negative ? -v : v;
}

const MONTHS_PT: Record<string, number> = {
  jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12,
  janeiro: 1, fevereiro: 2, 'março': 3, marco: 3, abril: 4, maio: 5, junho: 6, julho: 7,
  agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12,
};

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function validDate(y: number, m: number, d: number): string | null {
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1) return null;
  const dim = new Date(y, m, 0).getDate();
  if (d > dim) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

function expandYear(y: number): number {
  if (y >= 100) return y;
  return y >= 50 ? 1900 + y : 2000 + y;
}

/**
 * Converte datas em DD/MM/AAAA, DD/MM/AA, AAAA-MM-DD, MM/AAAA, "jan/2023", "janeiro de 2023",
 * número serial do Excel ou objeto Date em YYYY-MM-DD. Competências sem dia viram dia 1º.
 */
export function parseDateToken(raw: unknown): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return validDate(raw.getFullYear(), raw.getMonth() + 1, raw.getDate());
  }
  if (typeof raw === 'number') {
    // Serial do Excel (1900): 25569 = 01/01/1970
    if (raw > 1000 && raw < 80000) {
      const d = new Date(Math.round((raw - 25569) * 86400 * 1000));
      return validDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    }
    return null;
  }
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().toLowerCase();
  if (!s) return null;
  let m = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$/);
  if (m) return validDate(expandYear(Number(m[3])), Number(m[2]), Number(m[1]));
  m = s.match(/^(\d{4})[/.\-](\d{1,2})[/.\-](\d{1,2})(?:[t\s].*)?$/);
  if (m) return validDate(Number(m[1]), Number(m[2]), Number(m[3]));
  m = s.match(/^(\d{1,2})[/.\-](\d{4})$/);
  if (m) return validDate(Number(m[2]), Number(m[1]), 1);
  m = s.match(/^(\d{4})[/.\-](\d{1,2})$/);
  if (m) return validDate(Number(m[1]), Number(m[2]), 1);
  m = s.match(/^([a-zç]+)\.?\s*(?:\/|-|de)?\s*(\d{2,4})$/);
  if (m && MONTHS_PT[m[1]]) return validDate(expandYear(Number(m[2])), MONTHS_PT[m[1]], 1);
  return null;
}

/** Extrai a primeira data reconhecível de um texto livre (para linhas de PDF). */
export function findDatesInText(text: string): string[] {
  const out: string[] = [];
  const re = /\b(\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{4}|(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*\.?\s*(?:\/|-|de)?\s*\d{4})\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const d = parseDateToken(m[1]);
    if (d) out.push(d);
  }
  return out;
}

/** Valores monetários presentes em um texto livre (formatos com centavos). */
export function findMoneyInText(text: string): number[] {
  const out: number[] = [];
  const re = /(?:R\$\s*)?\(?-?\s*\d{1,3}(?:[.\s]\d{3})*,\d{2}\)?-?|(?:R\$\s*)?-?\d+,\d{2}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const v = parseMoney(m[0].replace(/\s(?=\d{3})/g, '.'));
    if (v !== null) out.push(v);
  }
  return out;
}

/** Percentuais presentes em um texto livre: com sinal de % ou com casas decimais. */
export function findPercentsInText(text: string): number[] {
  const out: number[] = [];
  const re = /[-−–]?\s?\d+(?:[.,]\d+)?\s*%|[-−–]?\d+[.,]\d+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const v = parsePercent(m[0]);
    if (v !== null) out.push(v);
  }
  return out;
}

/** Percentual "0,52%", "-0.32", "- 0,32%", "1,2345" → número em %. */
export function parsePercent(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (raw === null || raw === undefined) return null;
  const s = String(raw).replace('%', '').replace(/[\s\u00a0]/g, '').replace(/^[−–]/, '-');
  if (!s) return null;
  const hasComma = s.includes(',');
  const normalized = hasComma ? s.replace(/\./g, '').replace(',', '.') : s;
  const v = Number(normalized);
  return Number.isFinite(v) ? v : null;
}
