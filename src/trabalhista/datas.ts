const pad = (n: number) => String(n).padStart(2, '0');

export const ymDe = (iso: string) => iso.slice(0, 7);
export const diasNoMes = (ym: string) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
export const fimDoMes = (ym: string) => `${ym}-${pad(diasNoMes(ym))}`;
export const diaDe = (iso: string) => Number(iso.slice(8, 10));

export function somaMeses(ym: string, n: number): string {
  const total = +ym.slice(0, 4) * 12 + (+ym.slice(5, 7) - 1) + n;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}

export function somaDias(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Aniversário de n anos; 29/02 cai em 28/02 nos anos comuns. */
export function somaAnos(iso: string, n: number): string {
  const ym = `${+iso.slice(0, 4) + n}-${iso.slice(5, 7)}`;
  return `${ym}-${pad(Math.min(diaDe(iso), diasNoMes(ym)))}`;
}

export function meses(de: string, ate: string): string[] {
  const out: string[] = [];
  for (let m = de; m <= ate; m = somaMeses(m, 1)) out.push(m);
  return out;
}

export const menor = (a: string, b: string) => (a < b ? a : b);
export const maior = (a: string, b: string) => (a > b ? a : b);

/** Dias do mês dentro do intervalo, com as duas pontas. */
export function diasDentro(ym: string, de: string, ate: string): number {
  const a = maior(de, `${ym}-01`);
  const b = menor(ate, fimDoMes(ym));
  return a > b ? 0 : diaDe(b) - diaDe(a) + 1;
}

/** 0 = domingo */
export const diaDaSemana = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();

/** Feriados nacionais fixados em lei: Leis nº 662/1949, 6.802/1980 e 14.759/2023. */
export function ehFeriadoNacional(iso: string): boolean {
  const md = iso.slice(5);
  if (md === '11-20') return iso >= '2024-01-01';
  return ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '12-25'].includes(md);
}

/** Domingo de Páscoa (algoritmo de Meeus). */
export function pascoa(ano: number): string {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${ano}-${pad(Math.floor(n / 31))}-${pad((n % 31) + 1)}`;
}

/** Dia útil bancário, contagem usada na taxa diária da TR. */
export function ehDiaUtilBancario(iso: string): boolean {
  const ds = diaDaSemana(iso);
  if (ds === 0 || ds === 6 || ehFeriadoNacional(iso)) return false;
  const p = pascoa(+iso.slice(0, 4));
  return ![-48, -47, -2, 60].some((n) => somaDias(p, n) === iso);
}
