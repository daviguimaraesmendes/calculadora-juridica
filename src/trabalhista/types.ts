/** Datas em AAAA-MM-DD e competências em AAAA-MM. */

export type Motivo =
  | 'SEM_JUSTA_CAUSA'
  | 'RESCISAO_INDIRETA'
  | 'ACORDO'
  | 'PEDIDO_DEMISSAO'
  | 'JUSTA_CAUSA'
  | 'PRAZO_DETERMINADO'
  | 'ATIVO';

export interface FaixaSalarial {
  desde: string;
  valor: number;
}

export interface Contrato {
  reclamante: string;
  reclamada: string;
  processo: string;
  /** Código do município na tabela do PJe-Calc */
  municipio: number | null;
  admissao: string;
  /** Último dia de contrato, sem a projeção do aviso; vazio no contrato ativo */
  demissao: string;
  ajuizamento: string;
  liquidacao: string;
  motivo: Motivo;
  avisoIndenizado: boolean;
  salarios: FaixaSalarial[];
  /** Média ou parcelas variáveis somadas ao último salário no cálculo das verbas rescisórias */
  mediaVariavel: number;
  divisor: number;
  /** Aplica a jornada de 42 e 40 horas e os dois repousos da EC nº 141/2026 */
  ec141: boolean;
  aplicarPrescricao: boolean;
  /** Substitui o marco automático de cinco anos antes do ajuizamento */
  prescricaoInformada: string;
}

export type TipoPedido =
  | 'HORAS_EXTRAS'
  | 'INTERVALO'
  | 'ADICIONAL_NOTURNO'
  | 'INSALUBRIDADE'
  | 'PERICULOSIDADE'
  | 'DIFERENCA_SALARIAL'
  | 'FGTS_NAO_DEPOSITADO'
  | 'MENSAL'
  | 'UNICA';

export interface Pedido {
  id: string;
  tipo: TipoPedido;
  nome: string;
  /** Vazio = início ou fim do contrato */
  de: string;
  ate: string;
  /** Horas por mês */
  horas: number;
  /** Horas de meses específicos, no lugar da quantidade geral */
  horasPorMes: Record<string, number>;
  /** Adicional das horas ou grau do adicional, em % */
  percentual: number;
  /** Valor mensal ou valor único, em reais */
  valor: number;
  /** Base mensal do adicional de insalubridade; zero = salário mínimo do mês */
  base: number;
  reflexos: boolean;
  /** Reflete no repouso semanal (parcelas apuradas por hora) */
  dsr: boolean;
  /** Integra a base de cálculo das horas extras */
  integraHora: boolean;
  /** Parcela única: natureza salarial, para INSS e IR */
  salarial: boolean;
  /** Já pago em cada mês, lido do contracheque; reduz a parcela e os reflexos */
  pagoPorMes?: Record<string, number>;
  /** Valor de cada mês, no lugar do valor geral: verba trazida de um arquivo .PJC */
  valorPorMes?: Record<string, number>;
  /** Verba trazida de um .PJC: assunto e característica do arquivo de origem */
  assunto?: number;
  caracteristica?: Caracteristica;
}

export type RescisoriaId =
  | 'saldo'
  | 'aviso'
  | 'decimo'
  | 'feriasVencidas'
  | 'feriasDobro'
  | 'feriasProporcionais'
  | 'multa477'
  | 'multa467'
  | 'multaFgts';

export interface Rescisorias {
  ativo: boolean;
  /** Parcelas cobradas; as demais ficam de fora */
  incluir: Record<RescisoriaId, boolean>;
  /** Valor já pago de cada parcela */
  pago: Partial<Record<RescisoriaId, number>>;
  periodosVencidos: number;
  periodosEmDobro: number;
  /** Saldo do FGTS para fins rescisórios, base da multa sobre o que foi depositado */
  saldoFgts: number;
}

/** Origem da Taxa Legal nos meses em que a tabela do PJe-Calc difere da do Banco Central */
export type FonteTaxaLegal = 'BCB' | 'PJECALC';

/** Reflexo das horas no repouso desde a EC nº 141/2026: um sexto ou a contagem dos dois repousos */
export type CriterioRepouso = 'PORTARIA' | 'CALENDARIO';

export interface CalculoTrabalhista {
  versao: 1;
  contrato: Contrato;
  rescisorias: Rescisorias;
  pedidos: Pedido[];
  /** FGTS e multa sobre as verbas salariais cobradas */
  fgtsSobreVerbas: boolean;
  taxaLegal: FonteTaxaLegal;
  repouso: CriterioRepouso;
  /** O .PJC de origem usa os critérios da Fazenda Pública, que esta página não aplica */
  fazendaPublica?: boolean;
}

/** Característica da verba no PJe-Calc */
export type Caracteristica = 'COMUM' | 'DECIMO_TERCEIRO_SALARIO';

export interface Ocorrencia {
  ym: string;
  devido: number;
  pago: number;
}

export interface Verba {
  id: string;
  /** Verba que deu origem ao reflexo */
  origem: string;
  nome: string;
  memoria: string;
  /** Código do assunto na tabela do CNJ usada pelo PJe-Calc */
  assunto: number;
  caracteristica: Caracteristica;
  inss: boolean;
  irpf: boolean;
  ocorrencias: Ocorrencia[];
}
