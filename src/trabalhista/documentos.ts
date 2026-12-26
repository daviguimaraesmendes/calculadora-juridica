/** Leva para o cálculo o que foi lido do cartão de ponto e dos contracheques. */
import { horasExtrasPagas, type Contracheque } from './contracheque';
import { novoPedido } from './padrao';
import { emHoras, type MesApurado, type TotaisPonto } from './ponto';
import type { CalculoTrabalhista, FaixaSalarial, Pedido, TipoPedido } from './types';

interface VerbaDoPonto {
  id: string;
  campo: keyof TotaisPonto;
  tipo: TipoPedido;
  nome: string;
  percentual: number;
}

/** O id fixo faz a nova leitura substituir a anterior, em vez de repetir a verba. */
export const VERBAS_DO_PONTO: VerbaDoPonto[] = [
  { id: 'ponto-50', campo: 'extras', tipo: 'HORAS_EXTRAS', nome: 'Horas extras 50%', percentual: 50 },
  { id: 'ponto-100', campo: 'extras100', tipo: 'HORAS_EXTRAS', nome: 'Horas em domingos e feriados', percentual: 100 },
  { id: 'ponto-noturno', campo: 'noturno', tipo: 'ADICIONAL_NOTURNO', nome: 'Adicional noturno', percentual: 20 },
  { id: 'ponto-intervalo', campo: 'intervalo', tipo: 'INTERVALO', nome: 'Intervalo intrajornada suprimido', percentual: 50 },
  // Art. 66 da CLT e OJ 355 da SDI-1: paga como o intervalo intrajornada.
  { id: 'ponto-entre', campo: 'entreJornadas', tipo: 'INTERVALO', nome: 'Intervalo entre jornadas suprimido', percentual: 50 },
];

export function mediaMensal(meses: MesApurado[], campo: keyof TotaisPonto): number {
  return meses.length ? Math.round((emHoras(meses.reduce((t, m) => t + m[campo], 0)) / meses.length) * 100) / 100 : 0;
}

/** `usarMedia` aplica a média dos cartões lidos aos meses do contrato que ficaram sem cartão. */
export function aplicarPonto(calc: CalculoTrabalhista, meses: MesApurado[], ids: Set<string>, usarMedia: boolean): CalculoTrabalhista {
  const antigos = new Map(calc.pedidos.map((p) => [p.id, p]));
  const novos = VERBAS_DO_PONTO.filter((v) => ids.has(v.id) && meses.some((m) => m[v.campo] > 0)).map((v) =>
    novoPedido(v.tipo, {
      percentual: v.percentual,
      nome: v.nome,
      ...antigos.get(v.id),
      id: v.id,
      horas: usarMedia ? mediaMensal(meses, v.campo) : 0,
      horasPorMes: Object.fromEntries(meses.map((m) => [m.ym, emHoras(m[v.campo])])),
    })
  );
  return { ...calc, pedidos: [...novos, ...calc.pedidos.filter((p) => !VERBAS_DO_PONTO.some((v) => v.id === p.id))] };
}

/** Uma faixa por mudança de salário-base. */
export function faixasSalariais(lidos: Contracheque[]): FaixaSalarial[] {
  const out: FaixaSalarial[] = [];
  for (const c of [...lidos].sort((a, b) => a.competencia.localeCompare(b.competencia))) {
    if (!c.competencia || !c.salarioBase || out[out.length - 1]?.valor === c.salarioBase) continue;
    out.push({ desde: c.competencia, valor: c.salarioBase });
  }
  return out;
}

export function pagasPorMes(lidos: Contracheque[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of lidos) {
    const v = c.competencia ? horasExtrasPagas(c) : 0;
    if (v) out[c.competencia] = Math.round(((out[c.competencia] ?? 0) + v) * 100) / 100;
  }
  return out;
}

const horaExtra = (p: Pedido) => p.tipo === 'HORAS_EXTRAS';

/** As horas extras pagas são abatidas da primeira verba de horas extras (OJ 415 da SDI-1: pelo total, e não mês a mês). */
export function aplicarContracheques(calc: CalculoTrabalhista, lidos: Contracheque[], salarios: boolean, abater: boolean): CalculoTrabalhista {
  const faixas = faixasSalariais(lidos);
  const alvo = calc.pedidos.find(horaExtra)?.id;
  return {
    ...calc,
    contrato: salarios && faixas.length ? { ...calc.contrato, salarios: faixas } : calc.contrato,
    pedidos: abater ? calc.pedidos.map((p) => (p.id === alvo ? { ...p, pagoPorMes: pagasPorMes(lidos) } : p)) : calc.pedidos,
  };
}

export const temHorasExtras = (calc: CalculoTrabalhista) => calc.pedidos.some(horaExtra);
