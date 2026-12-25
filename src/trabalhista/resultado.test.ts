import { expect, it } from 'vitest';
import indices from '../../public/data/indices.json';
import type { Series } from './atualizacao';
import { calculoExemplo } from './padrao';
import { calcular } from './resultado';

/** Relatório do PJe-Calc 2.16.0 para o .PJC do exemplo, liquidado em 25/12/2026: [corrigido, juros]. */
const RELATORIO: Record<string, [number, number]> = {
  '13º salário – reflexo de horas extras': [2375.77, 515.47],
  '13º salário proporcional': [1360.44, 268.52],
  'Aviso prévio – reflexo de horas extras': [895.94, 176.84],
  'Aviso prévio indenizado': [3809.24, 751.86],
  'DSR – reflexo de horas extras': [5222.48, 1161.89],
  'FGTS sobre as verbas': [3528.05, 767.55],
  'Férias + 1/3 – reflexo de horas extras': [1835.18, 395.63],
  'Férias indenizadas + 1/3 – reflexo de horas extras': [1170.62, 231.05],
  'Férias proporcionais + 1/3': [1511.6, 298.36],
  'Férias vencidas + 1/3': [3627.85, 716.06],
  'Horas extras': [27058.81, 6019.98],
  'Multa de 40% do FGTS depositado': [4308.07, 850.32],
  'Multa de 40% sobre o FGTS das verbas': [1260.67, 277.3],
  'Multa do art. 477 da CLT': [2720.89, 537.04],
  'Saldo de salário': [1541.84, 304.33],
};

it('reproduz o relatório do PJe-Calc, verba por verba', () => {
  const series = structuredClone(indices.series) as unknown as Series;
  delete series.IPCA['2026-12']; // ainda não publicado na data do relatório
  const c = calculoExemplo();
  c.contrato.liquidacao = '2026-12-25';
  const r = calcular(c, series);
  expect(r.verbas.map((v) => v.nome).sort()).toEqual(Object.keys(RELATORIO).sort());
  for (const v of r.verbas) {
    expect(v.corrigido).toBe(RELATORIO[v.nome][0]);
    expect(Math.abs(v.juros - RELATORIO[v.nome][1])).toBeLessThan(0.05);
  }
  expect(r.corrigido).toBe(62227.45);
  expect(Math.abs(r.total - 75499.65)).toBeLessThan(0.1);
  expect(r.divergencia?.meses).toEqual([{ ym: '2026-04', bcb: 0.768672, pjecalc: 0.89577 }]);

  // Com a taxa oficial, muda só o total; o outro valor continua à vista
  const oficial = calcular({ ...c, taxaLegal: 'BCB' }, series);
  expect(oficial.total).toBe(75420.61);
  expect(oficial.corrigido).toBe(r.corrigido);
  expect(oficial.divergencia).toMatchObject({ totalBcb: 75420.61, totalPjecalc: r.total });
});
