import { describe, expect, it } from 'vitest';
import indices from '../../public/data/indices.json';
import { criarAtualizador, type Series } from './atualizacao';
import { ehDiaUtilBancario, fimDoMes, pascoa, somaAnos, somaMeses } from './datas';

const series = indices.series as unknown as Series;

/** Relatório do PJe-Calc 2.16.0: ajuizamento em 10/03/2023, liquidação em 30/11/2026. */
const FATORES = [
  1.366224245, 1.352831216, 1.340100263, 1.317310786, 1.309584239, 1.30061003, 1.298921432, 1.308473287, 1.313332618,
  1.311234643, 1.304321737, 1.297574351,
];
const TAXAS = [
  20.9952, 20.9952, 20.8981, 20.8426, 20.6765, 20.5282, 20.3652, 20.1246, 19.9442, 19.7949, 19.6443, 19.4373,
];

describe('atualização nos critérios do PJe-Calc', () => {
  const a = criarAtualizador(series, '2023-03-10', '2026-11-30', 'PJECALC');

  it('reproduz os doze fatores de correção do relatório com nove casas', () => {
    FATORES.forEach((f, i) => expect(a.fator(somaMeses('2022-01', i))).toBeCloseTo(f, 8));
    expect(a.faltantes()).toEqual([]);
  });

  it('reproduz as doze taxas de juros do relatório com quatro casas', () => {
    TAXAS.forEach((t, i) => expect(Math.abs(a.taxaJuros(fimDoMes(somaMeses('2022-01', i))) - t)).toBeLessThan(0.0002));
    expect(a.divergentes()).toEqual(['2026-04']);
  });

  it('ação posterior a 30/08/2024 não passa pela SELIC', () => {
    const b = criarAtualizador(series, '2025-02-01', '2025-03-31', 'PJECALC');
    const esperado =
      (1 + series.IPCA_E['2025-01'] / 100) * (1 + series.IPCA['2025-02'] / 100) * (1 + series.IPCA['2025-03'] / 100);
    expect(b.fator('2024-12')).toBeCloseTo(esperado, 10);
    expect(b.taxaJuros('2025-01-31')).toBeCloseTo(series.TAXA_LEGAL['2025-02'] + series.TAXA_LEGAL['2025-03'], 10);
  });

  it('não corrige nem conta juros da parcela vencida no mês da liquidação', () => {
    expect(a.fator('2026-11')).toBe(1);
    expect(a.taxaJuros('2026-11-30')).toBe(0);
  });

  it('aponta índice ainda não publicado em vez de presumir valor', () => {
    const c = criarAtualizador(series, '2025-02-01', '2099-01-31', 'PJECALC');
    c.fator('2098-12');
    expect(c.faltantes()).toEqual(['IPCA de 01/2099']);
  });
});

describe('datas', () => {
  it('calcula Páscoa, feriados móveis e aniversários', () => {
    expect(pascoa(2023)).toBe('2023-04-09');
    expect(pascoa(2026)).toBe('2026-04-05');
    expect(ehDiaUtilBancario('2023-02-20')).toBe(false);
    expect(ehDiaUtilBancario('2023-02-22')).toBe(true);
    expect(somaAnos('2020-02-29', 1)).toBe('2021-02-28');
  });
});
