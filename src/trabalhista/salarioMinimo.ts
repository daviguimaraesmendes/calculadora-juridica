/**
 * Salário mínimo nacional desde julho de 1994, em reais: [início da vigência (AAAA-MM), valor].
 * Fonte: Banco Central do Brasil, SGS, série 1619, consultada em 25/12/2026 (07/1994 a 12/2026).
 * 2027: Decreto nº 13.219, de 23/12/2026, art. 1º.
 * Incluir novo valor só depois do ato oficial.
 */
export const SALARIO_MINIMO: ReadonlyArray<readonly [string, number]> = [
  ['1994-07', 64.79], ['1994-09', 70], ['1995-05', 100], ['1996-05', 112], ['1997-05', 120], ['1998-05', 130],
  ['1999-05', 136], ['2000-04', 151], ['2001-04', 180], ['2002-04', 200], ['2003-04', 240], ['2004-05', 260],
  ['2005-05', 300], ['2006-04', 350], ['2007-04', 380], ['2008-03', 415], ['2009-02', 465], ['2010-01', 510],
  ['2011-01', 540], ['2011-03', 545], ['2012-01', 622], ['2013-01', 678], ['2014-01', 724], ['2015-01', 788],
  ['2016-01', 880], ['2017-01', 937], ['2018-01', 954], ['2019-01', 998], ['2020-01', 1039], ['2020-02', 1045],
  ['2021-01', 1100], ['2022-01', 1212], ['2023-01', 1302], ['2023-05', 1320], ['2024-01', 1412], ['2025-01', 1518],
  ['2026-01', 1621], ['2027-01', 1743],
];

/** Último ano com valor oficial na tabela. */
export const ULTIMO_ANO_MINIMO = SALARIO_MINIMO[SALARIO_MINIMO.length - 1][0].slice(0, 4);

/** Nulo antes de 07/1994 (outra moeda) e nos anos ainda sem valor na tabela. */
export function salarioMinimo(ym: string): number | null {
  if (ym.slice(0, 4) > ULTIMO_ANO_MINIMO) return null;
  return SALARIO_MINIMO.findLast(([from]) => from <= ym)?.[1] ?? null;
}
