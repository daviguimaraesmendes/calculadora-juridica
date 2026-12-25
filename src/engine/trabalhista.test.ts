import { describe, expect, it } from 'vitest';
import type { IndicesDatabase } from '../types/calculator';
import { calculateSingleAmount, makeCalcContext } from './calculator';
import { buildTrabalhistaRegime } from './presets';

/** Taxas constantes, para conferir a conta à mão. */
function base(taxas: Record<string, number>): IndicesDatabase {
  const meses: string[] = [];
  for (let ano = 2020; ano <= 2026; ano++)
    for (let m = 1; m <= 12; m++) meses.push(`${ano}-${String(m).padStart(2, '0')}`);
  return {
    updatedAt: '',
    meta: {},
    series: Object.fromEntries(
      Object.entries(taxas).map(([k, v]) => [k, Object.fromEntries(meses.map((ym) => [ym, v]))])
    ),
  } as unknown as IndicesDatabase;
}
const ctx = makeCalcContext(base({ IPCA_E: 1, TR: 0.1, SELIC: 0.8, IPCA: 0.5, TAXA_LEGAL: 0.3 }), []);
const calcular = (ajuizamento: string, inicio: string, fim: string) =>
  calculateSingleAmount(1000, inicio, fim, inicio, buildTrabalhistaRegime(ajuizamento), ctx);

describe('crédito trabalhista (ADC 58)', () => {
  it('encadeia as faixas pelo ajuizamento', () => {
    const faixas = (d: string) => buildTrabalhistaRegime(d).periods.map((p) => [p.startDate, p.endDate, p.correctionIndex, p.interestType]);
    expect(faixas('2023-03-10')).toEqual([
      ['', '2023-03-09', 'IPCA_E', 'TR'],
      ['2023-03-10', '2024-08-29', 'SELIC', 'SELIC'],
      ['2024-08-30', '', 'IPCA', 'TAXA_LEGAL'],
    ]);
    expect(faixas('2025-02-03')).toEqual([
      ['', '2025-02-02', 'IPCA_E', 'TR'],
      ['2025-02-03', '', 'IPCA', 'TAXA_LEGAL'],
    ]);
    expect(faixas('2024-08-30')).toHaveLength(2);
    expect(faixas('2024-08-29')[1]).toEqual(['2024-08-29', '2024-08-29', 'SELIC', 'SELIC']);
  });

  it('aplica as três fases', () => {
    // Pré-judicial jan e fev/2024; SELIC de mar a ago/2024; IPCA + Taxa Legal de set a dez/2024
    const r = calcular('2024-03-01', '2024-01-01', '2025-01-01');
    const corrigido = 1000 * 1.01 ** 2 * 1.005 ** 4;
    expect(r.baseCorrected).toBeCloseTo(corrigido, 6);
    expect(r.correctedAmount).toBeCloseTo(corrigido * (1 + 6 * 0.008), 6);
    expect(r.interestAmount).toBeCloseTo(corrigido * (2 * 0.001 + 4 * 0.003), 6);
    expect(r.warnings).toEqual([]);
  });

  it('ação posterior à Lei nº 14.905/2024 não passa pela SELIC', () => {
    const r = calcular('2025-03-01', '2025-01-01', '2025-06-01');
    const corrigido = 1000 * 1.01 ** 2 * 1.005 ** 3;
    expect(r.months.some((m) => m.interestType === 'SELIC')).toBe(false);
    expect(r.subtotal).toBeCloseTo(corrigido * (1 + 2 * 0.001 + 3 * 0.003), 6);
  });
});
