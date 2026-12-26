import { describe, expect, it } from 'vitest';
import { calculoExemplo, calculoVazio, novoPedido } from './padrao';
import type { CalculoTrabalhista } from './types';
import { apurarRescisorias, apurarVerbas, avos13, avosFerias, dataPrescricao, diasAviso, divisorEm, fatorDsr, percentualMultaFgts, validar } from './verbas';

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

  it('insalubridade acompanha o salário mínimo de cada ano', () => {
    const c = base();
    Object.assign(c.contrato, { demissao: '2027-02-28', ajuizamento: '2027-03-10', liquidacao: '2027-03-31' });
    c.pedidos = [novoPedido('INSALUBRIDADE', { percentual: 20 })];
    const { verbas, avisos } = apurarVerbas(c);
    const mes = (ym: string) => verbas[0].ocorrencias.find((o) => o.ym === ym)?.devido;
    expect([mes('2026-11'), mes('2027-01')]).toEqual([324.2, 348.6]);
    expect(avisos.filter((a) => a.includes('salário mínimo'))).toEqual([]);
  });

  describe('EC nº 141/2026', () => {
    const contrato = (d: Partial<CalculoTrabalhista> = {}) => {
      const c = { ...base(), ...d };
      Object.assign(c.contrato, { demissao: '2028-01-31', ajuizamento: '2028-02-10', liquidacao: '2028-02-28', salarios: [{ desde: '2021-01', valor: 4200 }] });
      c.pedidos = [novoPedido('HORAS_EXTRAS', { horas: 10 })];
      return c;
    };
    const mes = (c: CalculoTrabalhista, i: number, ym: string) => apurarVerbas(c).verbas[i].ocorrencias.find((o) => o.ym === ym)!.devido;

    it('troca o divisor nas duas datas e preserva o menor', () => {
      const d = (divisor: number, data: string, ec141 = true) => divisorEm({ divisor, ec141 }, data);
      expect([d(220, '2026-12-15'), d(220, '2026-12-16'), d(220, '2027-12-15'), d(220, '2027-12-16')]).toEqual([220, 210, 210, 200]);
      expect([d(180, '2027-12-16'), d(200, '2026-12-16'), d(220, '2027-12-16', false)]).toEqual([180, 200, 220]);
    });

    it('calcula a hora extra em cada fase e divide o mês da mudança pelos dias', () => {
      const c = contrato();
      expect(mes(c, 0, '2026-11')).toBe(286.36); // 4.200 / 220 x 1,5 x 10
      expect(mes(c, 0, '2026-12')).toBe(293.4); // 4.200 x 15 x (15/31/220 + 16/31/210)
      expect(mes(c, 0, '2027-01')).toBe(300); // 4.200 / 210 x 15
      expect(mes(c, 0, '2028-01')).toBe(315); // 4.200 / 200 x 15
      expect(apurarVerbas(c).verbas[0].memoria).toContain('base ÷ 220, depois 210, depois 200');
    });

    it('oferece um sexto ou a contagem dos dois repousos', () => {
      expect(mes(contrato({ repouso: 'PORTARIA' }), 1, '2027-01')).toBe(50); // 300 / 6
      // 01/2027: 5 sábados, 5 domingos e 01/01 em uma sexta-feira; 20 dias úteis
      expect(mes(contrato({ repouso: 'CALENDARIO' }), 1, '2027-01')).toBe(165); // 300 x 11/20
      // 12/2026: até o dia 15, 2 domingos e 13 dias úteis; depois, 1/6; peso (15/31)/220 e (16/31)/210
      expect(mes(contrato(), 1, '2026-12')).toBe(47.12);
      expect(mes(contrato(), 1, '2026-11')).toBe(mes(contrato({ repouso: 'CALENDARIO' }), 1, '2026-11'));
      expect(fatorDsr('2026-11-01', '2026-11-30')).toBeCloseTo(7 / 23, 10); // 5 domingos, 02 e 20; o dia 15 é domingo
    });

    it('só pede a escolha quando há repouso depois da mudança, e ela pode ser afastada', () => {
      expect(apurarVerbas(contrato()).escolheRepouso).toBe(true);
      const sem = contrato();
      sem.contrato.ec141 = false;
      expect(apurarVerbas(sem).escolheRepouso).toBe(false);
      expect(mes(sem, 0, '2028-01')).toBe(286.36);
      const antes = base();
      antes.pedidos = [novoPedido('HORAS_EXTRAS', { horas: 10 })];
      expect(apurarVerbas(antes).escolheRepouso).toBe(false);
    });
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

  it('dispensa o salário quando as verbas já vêm com valor e não há rescisórias', () => {
    const c = base();
    const semSalario = { ...c, contrato: { ...c.contrato, salarios: [] }, rescisorias: { ...c.rescisorias, ativo: false } };
    expect(validar({ ...semSalario, pedidos: [novoPedido('MENSAL', { nome: 'Diferença', valorPorMes: { '2023-01': 100 } })] })).not.toContain('Informe o salário.');
    expect(validar({ ...semSalario, pedidos: [novoPedido('HORAS_EXTRAS', { horas: 10 })] })).toContain('Informe o salário.');
  });

  it('calcula a multa do art. 477 sobre a remuneração, e não só sobre o salário-base', () => {
    const c = base();
    const com = { ...c, contrato: { ...c.contrato, mediaVariavel: 500 }, rescisorias: { ...c.rescisorias, ativo: true, incluir: { ...c.rescisorias.incluir, multa477: true } } };
    const multa = apurarRescisorias(com).find((v) => v.chave === 'multa477')!;
    expect(multa.valor).toBeCloseTo(c.contrato.salarios[c.contrato.salarios.length - 1].valor + 500, 2);
  });
});
