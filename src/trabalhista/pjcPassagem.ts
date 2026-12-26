/**
 * Leva o .PJC de uma página a outra: da entrada para o cálculo trabalhista e deste para a atualização de créditos,
 * que tem os critérios da Fazenda Pública. Fica no sessionStorage só durante a troca e é apagado na leitura.
 */
import { buildFazendaRegime, cloneRegime, type FazendaDevedor } from '../engine/presets';
import { createInitialState } from '../engine/state';
import type { CalculationState } from '../types/calculator';
import { somaMeses } from './datas';
import type { LeituraPjc } from './pjcLeitura';
import type { CalculoTrabalhista } from './types';

type Loja = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const CHAVE_TRABALHISTA = 'pjc_para_trabalhista';
const CHAVE_CREDITOS = 'pjc_para_creditos';

export interface PjcAberto extends LeituraPjc {
  nome: string;
}

function retirar<T>(loja: Loja, chave: string): T | null {
  try {
    const salvo = loja.getItem(chave);
    if (!salvo) return null;
    loja.removeItem(chave);
    return JSON.parse(salvo) as T;
  } catch {
    return null;
  }
}

export const guardarParaTrabalhista = (loja: Loja, p: PjcAberto): void => loja.setItem(CHAVE_TRABALHISTA, JSON.stringify(p));
export const retirarParaTrabalhista = (loja: Loja): PjcAberto | null => retirar(loja, CHAVE_TRABALHISTA);
export const guardarParaCreditos = (loja: Loja, c: CalculoTrabalhista): void => loja.setItem(CHAVE_CREDITOS, JSON.stringify(c));
export const retirarParaCreditos = (loja: Loja): CalculoTrabalhista | null => retirar(loja, CHAVE_CREDITOS);
export function haPjcParaCreditos(loja: Loja): boolean {
  try {
    return loja.getItem(CHAVE_CREDITOS) !== null;
  } catch {
    return false;
  }
}

export interface ParcelaPjc {
  descricao: string;
  data: string;
  valor: number;
}

/** Uma parcela por verba e mês, com vencimento no dia 1º do mês seguinte, como no PJe-Calc (Súmula 381 do TST). */
export function parcelasDoPjc(c: CalculoTrabalhista): ParcelaPjc[] {
  return c.pedidos.flatMap((p) =>
    Object.entries(p.valorPorMes ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([ym, valor]) => ({ descricao: `${p.nome} (${ym.slice(5)}/${ym.slice(0, 4)})`, data: `${somaMeses(ym, 1)}-01`, valor })),
  );
}

/** Palpite pelo nome; o usuário confere na aba dos critérios. */
export const devedorProvavel = (reclamada: string): FazendaDevedor =>
  /\buni[aã]o\b|(?<!distrito )federal|\binss\b|instituto nacional|\bibama\b|\bdnit\b|\bfunai\b/i.test(reclamada) ? 'UNIAO' : 'ESTADO_MUNICIPIO';

export function creditoDoPjc(c: CalculoTrabalhista): CalculationState {
  const base = createInitialState();
  const { contrato } = c;
  const regime = {
    ...cloneRegime(buildFazendaRegime({ devedor: devedorProvavel(contrato.reclamada), expedicao: '', criterioPrevio: 'SELIC' }), 'reg-pjc'),
    // Na Justiça do Trabalho, os juros correm do ajuizamento (CLT, art. 883)
    defaultInterestStart: 'AJUIZAMENTO' as const,
    // O PJe-Calc conta o mês da liquidação
    includeEndMonth: true,
  };
  return {
    ...base,
    title: 'Verbas do arquivo .PJC contra a Fazenda Pública',
    caseInfo: {
      ...base.caseInfo,
      processNumber: contrato.processo,
      filingDate: contrato.ajuizamento,
      baseDate: contrato.liquidacao || base.caseInfo.baseDate,
      parties: base.caseInfo.parties.map((x) => ({ ...x, name: x.role === 'EXEQUENTE' ? contrato.reclamante : contrato.reclamada })),
    },
    regimes: [regime, ...base.regimes.slice(1)],
    defaultRegimeId: regime.id,
    parcels: parcelasDoPjc(c).map((p, i) => ({
      id: `pjc-${i}`, description: p.descricao, category: 'PRINCIPAL', date: p.data, amount: Math.abs(p.valor), regimeId: regime.id,
      ...(p.valor < 0 ? { category: 'ABATIMENTO' as const } : {}),
    })),
    fees: base.fees.map((f) => ({ ...f, enabled: false })),
    fazendaPublica: { ...base.fazendaPublica, enabled: true },
  };
}
