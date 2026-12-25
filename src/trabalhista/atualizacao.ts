/**
 * Atualização do crédito trabalhista nos critérios do PJe-Calc:
 * IPCA-E + TRD antes do ajuizamento, SELIC até 29/08/2024 e IPCA + Taxa Legal desde 30/08/2024
 * (STF, ADC 58; TST, SDI-1, E-ED-RR-713-03.2010.5.04.0029; Lei nº 14.905/2024).
 *
 * Correção: começa no mês seguinte ao do vencimento (Súmula 381 do TST), inclui o mês da liquidação e divide
 * por dias corridos os meses em que o índice muda. A SELIC é somada, não capitalizada.
 * Juros: simples, sobre todo o valor corrigido; TRD por dia útil e Taxa Legal por dia corrido.
 *
 * Referência: relatório do PJe-Calc 2.16.0 reproduzido em atualizacao.test.ts.
 */
import { diasDentro, diasNoMes, ehDiaUtilBancario, fimDoMes, maior, menor, meses, somaDias, somaMeses, ymDe } from './datas';

import type { FonteTaxaLegal } from './types';

export type Series = Record<string, Record<string, number>>;

/** Início da vigência da Lei nº 14.905/2024 para correção e juros. */
export const MARCO_LEI_14905 = '2024-08-30';
export const LIQUIDACAO_MINIMA = '2024-09-01';

/**
 * Meses em que a tabela do PJe-Calc difere da Taxa Legal do Banco Central (SGS 29543), em % ao mês.
 * Abril/2026: 0,029859% ao dia, visto na versão 2.16.0 em 25/12/2026; o Banco Central publica 0,768672%.
 * Se o PJe-Calc corrigir a tabela, retirar o mês daqui.
 */
export const TAXA_LEGAL_PJECALC: Record<string, number> = { '2026-04': 0.89577 };

type Indice = 'IPCA_E' | 'SELIC' | 'IPCA';

interface Fase {
  de: string;
  ate: string;
  indice: Indice;
}

export function fases(ajuizamento: string): Fase[] {
  const comSelic = ajuizamento < MARCO_LEI_14905;
  return [
    { de: '0000-01-01', ate: somaDias(ajuizamento, -1), indice: 'IPCA_E' },
    ...(comSelic ? [{ de: ajuizamento, ate: somaDias(MARCO_LEI_14905, -1), indice: 'SELIC' as const }] : []),
    { de: comSelic ? MARCO_LEI_14905 : ajuizamento, ate: '9999-12-31', indice: 'IPCA' },
  ];
}

export interface Atualizador {
  /** Fator de correção da parcela vencida na competência */
  fator: (ymVencimento: string) => number;
  /** Juros em % para a parcela vencida no dia informado */
  taxaJuros: (vencimento: string) => number;
  /** Meses usados no cálculo e ainda sem índice publicado */
  faltantes: () => string[];
  /** Meses usados no cálculo em que a tabela do PJe-Calc difere da do Banco Central */
  divergentes: () => string[];
}

const NOMES: Record<string, string> = { IPCA_E: 'IPCA-E', SELIC: 'SELIC', IPCA: 'IPCA', TR: 'TR', TAXA_LEGAL: 'Taxa Legal' };

export function criarAtualizador(series: Series, ajuizamento: string, liquidacao: string, fonte: FonteTaxaLegal): Atualizador {
  const lista = fases(ajuizamento);
  const falta = new Set<string>();
  const divergente = new Set<string>();
  const fimYm = ymDe(liquidacao);

  const taxa = (serie: string, ym: string): number => {
    const v = series[serie]?.[ym];
    if (v === undefined) falta.add(`${NOMES[serie]} de ${ym.slice(5)}/${ym.slice(0, 4)}`);
    return v ?? 0;
  };

  const fatores = new Map<string, number>();
  const fatorDesde = (ym: string): number => {
    if (ym > fimYm) return 1;
    const pronto = fatores.get(ym);
    if (pronto !== undefined) return pronto;
    // Do fim para o começo, sem recursão
    let depois = 1;
    for (let m = fimYm; m >= ym; m = somaMeses(m, -1)) {
      const conhecido = fatores.get(m);
      if (conhecido !== undefined) {
        depois = conhecido;
        continue;
      }
      const noMes = lista.filter((f) => diasDentro(m, f.de, f.ate) > 0);
      const doMes = noMes.reduce(
        (p, f) => p * Math.pow(1 + taxa(f.indice, m) / 100, diasDentro(m, f.de, f.ate) / diasNoMes(m)),
        1
      );
      const termina = noMes[noMes.length - 1].indice;
      depois = termina === 'SELIC' ? doMes + depois - 1 : doMes * depois;
      fatores.set(m, depois);
    }
    return depois;
  };

  const uteis = new Map<string, number>();
  const trdNoPeriodo = (ym: string, de: string, ate: string): number => {
    const conta = (a: string, b: string) => {
      let n = 0;
      for (let d = a; d <= b; d = somaDias(d, 1)) if (ehDiaUtilBancario(d)) n++;
      return n;
    };
    if (!uteis.has(ym)) uteis.set(ym, conta(`${ym}-01`, fimDoMes(ym)));
    const total = uteis.get(ym)!;
    const diaria = (Math.pow(1 + taxa('TR', ym) / 100, 1 / total) - 1) * 100;
    return diaria * conta(maior(de, `${ym}-01`), menor(ate, fimDoMes(ym)));
  };

  const taxas = new Map<string, number>();
  const taxaJuros = (vencimento: string): number => {
    const pronta = taxas.get(vencimento);
    if (pronta !== undefined) return pronta;
    const inicio = somaDias(vencimento, 1);
    let total = 0;
    const fimTrd = menor(somaDias(ajuizamento, -1), liquidacao);
    if (inicio <= fimTrd) for (const m of meses(ymDe(inicio), ymDe(fimTrd))) total += trdNoPeriodo(m, inicio, fimTrd);
    const deLegal = maior(inicio, maior(ajuizamento, MARCO_LEI_14905));
    if (deLegal <= liquidacao) {
      for (const m of meses(ymDe(deLegal), fimYm)) {
        const doPjeCalc = TAXA_LEGAL_PJECALC[m];
        if (doPjeCalc !== undefined) divergente.add(m);
        total += ((fonte === 'PJECALC' && doPjeCalc !== undefined ? doPjeCalc : taxa('TAXA_LEGAL', m)) * diasDentro(m, deLegal, liquidacao)) / diasNoMes(m);
      }
    }
    taxas.set(vencimento, total);
    return total;
  };

  return { fator: (ym) => fatorDesde(somaMeses(ym, 1)), taxaJuros, faltantes: () => [...falta], divergentes: () => [...divergente] };
}
