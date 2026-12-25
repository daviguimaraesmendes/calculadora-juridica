import { describe, expect, it } from 'vitest';
import { calculoExemplo, calculoVazio, novoPedido } from './padrao';
import type { CalculoTrabalhista } from './types';
import { apurarRescisorias, apurarVerbas, avos13, avosFerias, dataPrescricao, diasAviso, percentualMultaFgts, validar } from './verbas';

const base = (): CalculoTrabalhista => {
  const c = calculoVazio();
  Object.assign(c.contrato, {
    admissao: '2021-01-01', demissao: '2023-12-31', ajuizamento: '2024-03-01', liquidacao: '2026-11-30',
    salarios: [{ desde: '2021-01', valor: 2200 }], municipio: 1389,
  });
  return c;
};

describe('verbas trabalhistas', () => {
  it('conta aviso, avos e rescisórias do exemplo', () => {
    const c = calculoExemplo();
    expect(diasAviso(c.contrato)).toBe(42);
    expect(avos13(2024, '2020-02-03', '2024-06-28')).toBe(6);
    expect(avosFerias('2024-02-03', '2024-06-28')).toBe(5);
    const r = Object.fromEntries(apurarRescisorias(c).map((v) => [v.chave, v.valor]));
    expect(r.saldo).toBe(1360); // 2.400 / 30 x 17
    expect(r.aviso).toBe(3360); // 2.400 / 30 x 42
    expect(r.decimo).toBe(1200); // 2.400 x 6/12
    expect(r.feriasProporcionais).toBeCloseTo(1333.33, 2); // 2.400 x 5/12 x 4/3
    expect(r.feriasVencidas).toBe(3200);
    expect(r.multaFgts).toBe(3800);
  });

  it('apura a hora extra pelo divisor, com adicional', () => {
    const c = base();
    c.pedidos = [novoPedido('HORAS_EXTRAS', { horas: 10, horasPorMes: { '2022-03': 4 } })];
    const he = apurarVerbas(c).verbas[0];
    expect(he.ocorrencias).toHaveLength(36);
    expect(he.ocorrencias[0].devido).toBe(150); // 2.200 / 220 x 1,5 x 10
    expect(he.ocorrencias.find((o) => o.ym === '2022-03')?.devido).toBe(60);
  });

  it('não apura reflexo do intervalo, de natureza indenizatória', () => {
    const c = base();
    c.pedidos = [novoPedido('INTERVALO', { horas: 10 })];
    expect(apurarVerbas(c).verbas).toHaveLength(1);
  });

  it('corta as verbas pela prescrição de cinco anos', () => {
    const c = base();
    Object.assign(c.contrato, { admissao: '2015-01-01', salarios: [{ desde: '2015-01', valor: 2200 }] });
    c.pedidos = [novoPedido('HORAS_EXTRAS', { horas: 10 })];
    expect(dataPrescricao(c.contrato)).toBe('2019-03-01');
    expect(apurarVerbas(c).verbas[0].ocorrencias[0].ym).toBe('2019-03');
    c.contrato.aplicarPrescricao = false;
    expect(apurarVerbas(c).verbas[0].ocorrencias[0].ym).toBe('2015-01');
  });

  it('segue a forma de saída na multa do FGTS', () => {
    const pct = (motivo: CalculoTrabalhista['contrato']['motivo']) => percentualMultaFgts({ ...base().contrato, motivo });
    expect([pct('SEM_JUSTA_CAUSA'), pct('ACORDO'), pct('PEDIDO_DEMISSAO'), pct('JUSTA_CAUSA')]).toEqual([40, 20, 0, 0]);
  });

  it('aponta o que falta antes de calcular', () => {
    expect(validar(calculoVazio()).length).toBeGreaterThan(0);
    expect(validar(base())).toEqual([]);
  });
});
