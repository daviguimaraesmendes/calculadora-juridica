import { criarAtualizador, TAXA_LEGAL_PJECALC, type Atualizador, type Series } from './atualizacao';
import { fimDoMes, menor } from './datas';
import type { CalculoTrabalhista, FonteTaxaLegal, Ocorrencia, Verba } from './types';
import { apurarVerbas, cent, fimContrato, type ResultadoVerbas } from './verbas';

export interface OcorrenciaAtualizada extends Ocorrencia {
  diferenca: number;
  fator: number;
  corrigido: number;
  taxa: number;
  juros: number;
}

export interface VerbaAtualizada extends Omit<Verba, 'ocorrencias'> {
  ocorrencias: OcorrenciaAtualizada[];
  nominal: number;
  corrigido: number;
  juros: number;
  total: number;
}

export interface Resultado extends Omit<ResultadoVerbas, 'verbas'> {
  verbas: VerbaAtualizada[];
  nominal: number;
  corrigido: number;
  juros: number;
  total: number;
  faltantes: string[];
  /** Existe quando o cálculo passa por mês em que a tabela do PJe-Calc difere da do Banco Central */
  divergencia: DivergenciaTaxaLegal | null;
  /** Existe quando há reflexo de horas no repouso desde a EC nº 141/2026 */
  repouso: DivergenciaRepouso | null;
}

export interface DivergenciaRepouso {
  totalPortaria: number;
  totalCalendario: number;
}

export interface DivergenciaTaxaLegal {
  meses: { ym: string; bcb: number; pjecalc: number }[];
  totalBcb: number;
  totalPjecalc: number;
}

const soma = <T>(l: T[], f: (x: T) => number) => cent(l.reduce((t, x) => t + f(x), 0));

export function atualizarVerbas(verbas: Verba[], a: Atualizador, fim: string): VerbaAtualizada[] {
  return verbas.map((v) => {
    const ocorrencias = v.ocorrencias.map((o) => {
      const diferenca = cent(o.devido - o.pago);
      const fator = a.fator(o.ym);
      const taxa = a.taxaJuros(menor(fimDoMes(o.ym), fim));
      const corrigido = cent(diferenca * fator);
      return { ...o, diferenca, fator, corrigido, taxa, juros: cent((corrigido * taxa) / 100) };
    });
    const corrigido = soma(ocorrencias, (o) => o.corrigido);
    const juros = soma(ocorrencias, (o) => o.juros);
    return { ...v, ocorrencias, nominal: soma(ocorrencias, (o) => o.diferenca), corrigido, juros, total: cent(corrigido + juros) };
  });
}

export function calcular(calc: CalculoTrabalhista, series: Series): Resultado {
  const r = apurarVerbas(calc);
  if (r.erros.length) return { ...r, verbas: [], nominal: 0, corrigido: 0, juros: 0, total: 0, faltantes: [], divergencia: null, repouso: null };
  const apurar = (fonte: FonteTaxaLegal, nominais = r.verbas) => {
    const a = criarAtualizador(series, calc.contrato.ajuizamento, calc.contrato.liquidacao, fonte);
    const verbas = atualizarVerbas(nominais, a, fimContrato(calc.contrato));
    return { a, verbas, total: soma(verbas, (v) => v.total) };
  };
  const { a, verbas, total } = apurar(calc.taxaLegal);
  const meses = a.divergentes().map((ym) => ({ ym, bcb: series.TAXA_LEGAL[ym], pjecalc: TAXA_LEGAL_PJECALC[ym] }));
  const outro = meses.length ? apurar(calc.taxaLegal === 'BCB' ? 'PJECALC' : 'BCB').total : 0;
  const criterio = calc.repouso === 'PORTARIA' ? 'CALENDARIO' : 'PORTARIA';
  const outroRepouso = r.escolheRepouso ? apurar(calc.taxaLegal, apurarVerbas({ ...calc, repouso: criterio }).verbas).total : 0;
  return {
    ...r,
    verbas,
    nominal: soma(verbas, (v) => v.nominal),
    corrigido: soma(verbas, (v) => v.corrigido),
    juros: soma(verbas, (v) => v.juros),
    total,
    faltantes: a.faltantes(),
    divergencia: meses.length
      ? { meses, totalBcb: calc.taxaLegal === 'BCB' ? total : outro, totalPjecalc: calc.taxaLegal === 'BCB' ? outro : total }
      : null,
    repouso: r.escolheRepouso
      ? { totalPortaria: criterio === 'PORTARIA' ? outroRepouso : total, totalCalendario: criterio === 'PORTARIA' ? total : outroRepouso }
      : null,
  };
}
