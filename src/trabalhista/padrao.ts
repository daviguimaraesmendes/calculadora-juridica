import { todayISO } from '../utils/format';
import type { CalculoTrabalhista, Pedido, TipoPedido } from './types';

export const TIPOS: Record<TipoPedido, { nome: string; ajuda: string; inicial: Partial<Pedido> }> = {
  HORAS_EXTRAS: { nome: 'Horas extras', ajuda: 'Informe a média de horas por mês; dá para ajustar mês a mês.', inicial: { percentual: 50, dsr: true } },
  INTERVALO: { nome: 'Intervalo intrajornada suprimido', ajuda: 'Só o tempo suprimido, com 50% e sem reflexos (art. 71, § 4º, da CLT).', inicial: { percentual: 50, reflexos: false } },
  ADICIONAL_NOTURNO: { nome: 'Adicional noturno', ajuda: 'Horas noturnas por mês, já com a hora reduzida de 52min30s.', inicial: { percentual: 20, dsr: true } },
  INSALUBRIDADE: { nome: 'Adicional de insalubridade', ajuda: 'Grau de 10%, 20% ou 40% sobre o salário mínimo, salvo base mais favorável.', inicial: { percentual: 20, integraHora: true } },
  PERICULOSIDADE: { nome: 'Adicional de periculosidade', ajuda: '30% do salário-base.', inicial: { percentual: 30, integraHora: true } },
  DIFERENCA_SALARIAL: { nome: 'Diferença salarial', ajuda: 'Piso, equiparação, desvio de função ou salário pago por fora: informe quanto faltou por mês.', inicial: { integraHora: true } },
  FGTS_NAO_DEPOSITADO: { nome: 'FGTS não depositado', ajuda: '8% do salário dos meses sem depósito, com a multa que couber.', inicial: { reflexos: false } },
  MENSAL: { nome: 'Outra verba mensal', ajuda: 'Valor por mês que você define, com ou sem reflexos.', inicial: { reflexos: false, salarial: true } },
  UNICA: { nome: 'Outra verba, valor único', ajuda: 'Um valor com data certa, dentro do contrato.', inicial: { reflexos: false, salarial: false } },
};

let seq = 0;
export function novoPedido(tipo: TipoPedido, dados: Partial<Pedido> = {}): Pedido {
  return {
    id: `p${Date.now().toString(36)}${(seq++).toString(36)}`,
    tipo,
    nome: TIPOS[tipo].nome,
    de: '',
    ate: '',
    horas: 0,
    horasPorMes: {},
    percentual: 0,
    valor: 0,
    base: 0,
    reflexos: true,
    dsr: false,
    integraHora: false,
    salarial: true,
    ...TIPOS[tipo].inicial,
    ...dados,
  };
}

export function calculoVazio(): CalculoTrabalhista {
  return {
    versao: 1,
    contrato: {
      reclamante: '',
      reclamada: '',
      processo: '',
      municipio: null,
      admissao: '',
      demissao: '',
      ajuizamento: '',
      liquidacao: todayISO(),
      motivo: 'SEM_JUSTA_CAUSA',
      avisoIndenizado: true,
      salarios: [{ desde: '', valor: 0 }],
      mediaVariavel: 0,
      divisor: 220,
      ec141: true,
      aplicarPrescricao: true,
      prescricaoInformada: '',
    },
    rescisorias: {
      ativo: false,
      incluir: {
        saldo: true,
        aviso: true,
        decimo: true,
        feriasVencidas: true,
        feriasDobro: true,
        feriasProporcionais: true,
        multa477: false,
        multa467: false,
        multaFgts: true,
      },
      pago: {},
      periodosVencidos: 0,
      periodosEmDobro: 0,
      saldoFgts: 0,
    },
    pedidos: [],
    fgtsSobreVerbas: true,
    taxaLegal: 'PJECALC',
    repouso: 'PORTARIA',
  };
}

export function calculoExemplo(): CalculoTrabalhista {
  const c = calculoVazio();
  return {
    ...c,
    contrato: {
      ...c.contrato,
      reclamante: 'Reclamante de exemplo',
      reclamada: 'Empresa de exemplo Ltda.',
      municipio: 1389,
      admissao: '2020-02-03',
      demissao: '2024-05-17',
      ajuizamento: '2024-06-20',
      salarios: [
        { desde: '2020-02', valor: 1800 },
        { desde: '2022-05', valor: 2100 },
        { desde: '2023-05', valor: 2400 },
      ],
    },
    rescisorias: { ...c.rescisorias, ativo: true, periodosVencidos: 1, saldoFgts: 9500, incluir: { ...c.rescisorias.incluir, multa477: true } },
    pedidos: [novoPedido('HORAS_EXTRAS', { horas: 30 })],
  };
}
