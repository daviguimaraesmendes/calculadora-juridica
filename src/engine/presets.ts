import type { RegimePeriod, UpdateRegime } from '../types/calculator';

function period(p: Partial<RegimePeriod> & Pick<RegimePeriod, 'id' | 'label'>): RegimePeriod {
  return {
    startDate: '',
    endDate: '',
    correctionIndex: 'NONE',
    ignoreDeflation: false,
    interestType: 'NONE',
    fixedInterestRate: 0,
    interestCapitalization: 'SIMPLE',
    compensatoryRateMonthly: 0,
    interestPercentOfSeries: 100,
    selicAccumulation: 'SIMPLE',
    selicBase: 'PRINCIPAL',
    preInterestCorrection: '',
    ...p,
  };
}

const LEI_14905_PERIOD = period({
  id: 'p2',
  label: 'Vigência da Lei nº 14.905/2024 (arts. 389 e 406 do CC)',
  startDate: '2024-08-30',
  correctionIndex: 'IPCA',
  interestType: 'TAXA_LEGAL',
});

export const PRESET_REGIMES: UpdateRegime[] = [
  {
    id: 'preset-civel-tema1368',
    name: 'Cível – Tema 1368 STJ (SELIC até 29/08/2024 → IPCA + Taxa Legal)',
    description:
      'Até 29/08/2024: SELIC como taxa do art. 406 do CC (Tema 1368 STJ), com correção pelo INPC antes do termo inicial dos juros. A partir de 30/08/2024: IPCA + Taxa Legal.',
    proRataMode: 'FULL_MONTH',
    includeStartMonth: true,
    includeEndMonth: false,
    defaultInterestStart: 'CITACAO',
    customInterestDate: '',
    periods: [
      period({
        id: 'p1',
        label: 'Art. 406 do CC – SELIC (Tema 1368 STJ)',
        endDate: '2024-08-29',
        correctionIndex: 'SELIC',
        interestType: 'SELIC',
        preInterestCorrection: 'INPC',
      }),
      LEI_14905_PERIOD,
    ],
  },
  {
    id: 'preset-civel-lei-14905-inpc',
    name: 'Cível – INPC + 1% a.m. → IPCA + Taxa Legal (Lei 14.905/2024)',
    description:
      'Até 29/08/2024: INPC + juros de 1% a.m. simples (quando assim fixado no título). A partir de 30/08/2024: IPCA + Taxa Legal.',
    proRataMode: 'FULL_MONTH',
    includeStartMonth: true,
    includeEndMonth: false,
    defaultInterestStart: 'CITACAO',
    customInterestDate: '',
    periods: [
      period({
        id: 'p1',
        label: 'Anterior à Lei nº 14.905/2024 (INPC + 1% a.m.)',
        endDate: '2024-08-29',
        correctionIndex: 'INPC',
        interestType: 'FIXED_MONTHLY',
        fixedInterestRate: 1,
      }),
      LEI_14905_PERIOD,
    ],
  },
  {
    id: 'preset-civel-lei-14905-ipcae',
    name: 'Cível / Federal – IPCA-E + 1% a.m. → IPCA + Taxa Legal',
    description:
      'Até 29/08/2024: IPCA-E + juros de 1% a.m. simples. A partir de 30/08/2024: IPCA + Taxa Legal.',
    proRataMode: 'FULL_MONTH',
    includeStartMonth: true,
    includeEndMonth: false,
    defaultInterestStart: 'CITACAO',
    customInterestDate: '',
    periods: [
      period({
        id: 'p1',
        label: 'Anterior à Lei nº 14.905/2024 (IPCA-E + 1% a.m.)',
        endDate: '2024-08-29',
        correctionIndex: 'IPCA_E',
        interestType: 'FIXED_MONTHLY',
        fixedInterestRate: 1,
      }),
      LEI_14905_PERIOD,
    ],
  },
  {
    id: 'preset-somente-correcao-inpc',
    name: 'Apenas Correção Monetária – INPC (Custas / Ressarcimentos)',
    description: 'Atualização monetária pura pelo INPC (IBGE), sem juros moratórios.',
    proRataMode: 'FULL_MONTH',
    includeStartMonth: true,
    includeEndMonth: false,
    defaultInterestStart: 'PARCEL_DATE',
    customInterestDate: '',
    periods: [period({ id: 'p1', label: 'INPC sem juros', correctionIndex: 'INPC' })],
  },
  {
    id: 'preset-somente-correcao-ipcae',
    name: 'Apenas Correção Monetária – IPCA-E',
    description: 'Atualização monetária pura pelo IPCA-E (IBGE), sem juros moratórios.',
    proRataMode: 'FULL_MONTH',
    includeStartMonth: true,
    includeEndMonth: false,
    defaultInterestStart: 'PARCEL_DATE',
    customInterestDate: '',
    periods: [period({ id: 'p1', label: 'IPCA-E sem juros', correctionIndex: 'IPCA_E' })],
  },
  {
    id: 'preset-somente-correcao-ipca',
    name: 'Apenas Correção Monetária – IPCA',
    description: 'Atualização monetária pura pelo IPCA (IBGE), sem juros moratórios (índice do art. 389, parágrafo único, do CC).',
    proRataMode: 'FULL_MONTH',
    includeStartMonth: true,
    includeEndMonth: false,
    defaultInterestStart: 'PARCEL_DATE',
    customInterestDate: '',
    periods: [period({ id: 'p1', label: 'IPCA sem juros', correctionIndex: 'IPCA' })],
  },
  {
    id: 'preset-selic-pura',
    name: 'SELIC Pura (Tributário / englobada)',
    description:
      'Taxa SELIC mensal acumulada (BCB 4390), englobando correção monetária e juros, sem cumulação.',
    proRataMode: 'FULL_MONTH',
    includeStartMonth: true,
    includeEndMonth: false,
    defaultInterestStart: 'PARCEL_DATE',
    customInterestDate: '',
    periods: [
      period({ id: 'p1', label: 'SELIC englobada', correctionIndex: 'SELIC', interestType: 'SELIC' }),
    ],
  },
  {
    id: 'preset-contratual-igpm',
    name: 'Contratual – IGP-M + 1% a.m.',
    description: 'Correção pelo IGP-M (FGV), sem deflação, cumulada com juros moratórios de 1% a.m. simples.',
    proRataMode: 'FULL_MONTH',
    includeStartMonth: true,
    includeEndMonth: false,
    defaultInterestStart: 'PARCEL_DATE',
    customInterestDate: '',
    periods: [
      period({
        id: 'p1',
        label: 'IGP-M + 1% a.m.',
        correctionIndex: 'IGPM',
        ignoreDeflation: true,
        interestType: 'FIXED_MONTHLY',
        fixedInterestRate: 1,
      }),
    ],
  },
];

export function blankPeriod(id: string, label: string, startDate = ''): RegimePeriod {
  return period({ id, label, startDate, correctionIndex: 'IPCA', interestType: 'TAXA_LEGAL' });
}

export function cloneRegime(regime: UpdateRegime, newId?: string): UpdateRegime {
  return {
    ...regime,
    id: newId ?? `reg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    periods: regime.periods.map((p, idx) => ({
      ...p,
      id: `per-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    })),
  };
}

export type FazendaDevedor = 'UNIAO' | 'ESTADO_MUNICIPIO';

/** Critério entre o marco da EC 136/2025 e a expedição do requisitório (STF, Tema 1.484, sem julgamento). */
export type FazendaCriterioPrevio = 'SELIC' | 'LEGISLACAO' | 'EC136';

export type FazendaRequisitorio = 'PRECATORIO' | 'RPV';

export interface FazendaOptions {
  devedor: FazendaDevedor;
  /** Data de expedição do precatório ou da RPV (YYYY-MM-DD); vazia se ainda não expedido */
  expedicao: string;
  criterioPrevio: FazendaCriterioPrevio;
  /** Só o precatório tem o prazo do art. 100, § 5º, da Constituição. Padrão: precatório */
  requisitorio?: FazendaRequisitorio;
}

/** Data-limite anual de apresentação do precatório para inclusão no orçamento do ano seguinte. */
function dataLimite(ano: number): string {
  if (ano <= 2021) return `${ano}-07-01`;
  if (ano <= 2025) return `${ano}-04-02`; // EC 114/2021
  return `${ano}-02-01`; // EC 136/2025
}

/**
 * Prazo constitucional de pagamento (CF, art. 100, § 5º): da expedição até 31 de dezembro do ano seguinte
 * à data-limite em que o precatório entra no orçamento.
 */
export function prazoConstitucional(expedicao: string): { inicio: string; fim: string } {
  let ano = Number(expedicao.slice(0, 4));
  if (expedicao > dataLimite(ano)) ano += 1;
  return { inicio: expedicao, fim: `${ano + 1}-12-31` };
}

function dayAfter(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Separa das faixas o prazo constitucional, em que incide só a correção monetária. */
function aplicarPrazo(periods: RegimePeriod[], inicio: string, fim: string, marco: string): RegimePeriod[] {
  return periods.flatMap((p) => {
    const de = p.startDate > inicio ? p.startDate : inicio;
    const ate = p.endDate && p.endDate < fim ? p.endDate : fim;
    if (de > ate) return [p];
    const out: RegimePeriod[] = [];
    if (p.startDate < de) out.push({ ...p, endDate: dayBefore(de) });
    out.push(
      period({
        id: `${p.id}-prazo`,
        label: 'Prazo constitucional (art. 100, § 5º, da CF): só correção',
        startDate: de,
        endDate: ate,
        // Tema 1.335 do STF e Res. CNJ 303/2019, art. 21-A, § 5º: IPCA-E, sem SELIC; depois do marco, IPCA
        correctionIndex: de >= marco ? 'IPCA' : 'IPCA_E',
      })
    );
    if (!p.endDate || p.endDate > ate) out.push({ ...p, id: `${p.id}-apos`, startDate: dayAfter(ate) });
    return out;
  });
}

/**
 * Início da EC 136/2025: setembro de 2025 para a União (EC 113/2021, art. 3º, na nova redação;
 * Provimento CNJ 207/2025, art. 2º) e 1º/08/2025 para os demais entes (ADCT, art. 97, § 16).
 */
export const EC136_INICIO: Record<FazendaDevedor, string> = {
  UNIAO: '2025-09-01',
  ESTADO_MUNICIPIO: '2025-08-01',
};

function dayBefore(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function formatDate(date: string): string {
  return date.split('-').reverse().join('/');
}

/** Regime de condenação contra a Fazenda Pública, com a EC 136/2025 a partir da expedição. */
export function buildFazendaRegime({
  devedor,
  expedicao,
  criterioPrevio,
  requisitorio = 'PRECATORIO',
}: FazendaOptions): UpdateRegime {
  const marco = EC136_INICIO[devedor];
  const expedidoAntesDoMarco = !!expedicao && expedicao <= marco;
  const inicioEc136 = expedidoAntesDoMarco ? marco : expedicao;
  const fimPrevio = inicioEc136 ? dayBefore(inicioEc136) : '';
  const ec136 = {
    correctionIndex: 'IPCA',
    interestType: 'FIXED_ANNUAL',
    fixedInterestRate: 2,
    capBySelic: true,
    // Res. CJF 983/2026, art. 7º, §§ 3º, 6º e 7º: SELIC sobre o principal e os juros, para todos os entes
    capSelicBase: 'CONSOLIDATED' as const,
  };
  const prazo = expedicao && requisitorio === 'PRECATORIO' ? prazoConstitucional(expedicao) : null;

  const periods: RegimePeriod[] = [
    period({
      id: 'p1',
      label: 'Tema 810 STF / Lei 11.960/2009',
      endDate: '2021-12-08',
      correctionIndex: 'IPCA_E',
      interestType: 'POUPANCA',
    }),
    period({
      id: 'p2',
      label: 'EC nº 113/2021 (SELIC englobada)',
      startDate: '2021-12-09',
      endDate: dayBefore(marco),
      correctionIndex: 'SELIC',
      interestType: 'SELIC',
      selicBase: 'CONSOLIDATED',
    }),
  ];

  if (!expedidoAntesDoMarco) {
    const previo = { id: 'p3', startDate: marco, endDate: fimPrevio };
    if (criterioPrevio === 'SELIC') {
      periods.push(
        period({
          ...previo,
          label: 'Antes da expedição: SELIC mantida (Tema 1.484 STF, pendente)',
          correctionIndex: 'SELIC',
          interestType: 'SELIC',
          selicBase: 'CONSOLIDATED',
        })
      );
    } else if (criterioPrevio === 'LEGISLACAO') {
      periods.push(
        period({
          ...previo,
          label: 'Antes da expedição: IPCA-E + poupança (Tema 1.484 STF, pendente)',
          correctionIndex: 'IPCA_E',
          interestType: 'POUPANCA',
        })
      );
    } else {
      periods.push(
        period({
          ...previo,
          ...ec136,
          label: 'Antes da expedição: IPCA + 2% a.a. por extensão (Tema 1.484 STF, pendente)',
        })
      );
    }
  }
  if (inicioEc136) {
    periods.push(
      period({
        id: 'p4',
        label: `EC nº 136/2025, após ${prazo && prazo.fim >= inicioEc136 ? 'o prazo constitucional' : 'a expedição'} (IPCA + 2% a.a., teto SELIC)`,
        startDate: inicioEc136,
        ...ec136,
      })
    );
  }

  const previoTexto = {
    SELIC: 'SELIC mantida',
    LEGISLACAO: 'IPCA-E + juros da poupança',
    EC136: 'IPCA + 2% a.a., por extensão da EC 136/2025',
  }[criterioPrevio];
  const fundamento =
    devedor === 'UNIAO'
      ? 'art. 3º da EC 113/2021, na redação da EC 136/2025'
      : 'art. 97, §§ 16 e 16-A, do ADCT, na redação da EC 136/2025';
  const partes = [
    'Até 08/12/2021: IPCA-E + juros da poupança (Tema 810 STF).',
    `De 09/12/2021 a ${formatDate(dayBefore(marco))}: SELIC englobada sobre o valor consolidado (EC 113/2021).`,
  ];
  if (!expedidoAntesDoMarco) {
    partes.push(
      `De ${formatDate(marco)} até ${fimPrevio ? formatDate(fimPrevio) : 'a expedição do requisitório'}: ${previoTexto}, critério adotado na pendência do Tema 1.484 do STF.`
    );
  }
  if (prazo) {
    partes.push(
      `De ${formatDate(prazo.inicio)} (expedição) a ${formatDate(prazo.fim)}, prazo constitucional de pagamento do precatório: só correção monetária, sem juros (art. 100, § 5º, da CF; Temas 1.037 e 1.335 do STF).`
    );
  }
  if (inicioEc136) {
    const vencido = !!prazo && prazo.fim >= inicioEc136;
    const desde = vencido ? dayAfter(prazo.fim) : inicioEc136;
    partes.push(
      `Desde ${formatDate(desde)}${vencido ? ' (prazo vencido sem pagamento)' : expedidoAntesDoMarco ? '' : ' (expedição)'}: IPCA + juros simples de 2% a.a., limitados à SELIC do mesmo intervalo (${fundamento}). Quando o teto se aplica, a SELIC incide sobre o principal e os juros anteriores (Res. CJF 983/2026, art. 7º).`
    );
  }

  const ente = devedor === 'UNIAO' ? 'União' : 'Estado, DF ou Município';
  return {
    id: 'preset-fazenda',
    name: `Fazenda Pública – ${ente} (${expedicao ? `${requisitorio === 'RPV' ? 'RPV expedida' : 'precatório expedido'} em ${formatDate(expedicao)}` : 'requisitório não expedido'})`,
    description: partes.join(' '),
    proRataMode: 'FULL_MONTH',
    includeStartMonth: true,
    includeEndMonth: false,
    defaultInterestStart: 'CITACAO',
    customInterestDate: '',
    periods: prazo ? aplicarPrazo(periods, prazo.inicio, prazo.fim, marco) : periods,
  };
}

/**
 * Crédito trabalhista contra empregador privado (STF, ADC 58; TST, SDI-1, E-ED-RR-713-03.2010.5.04.0029):
 * IPCA-E + TRD antes da ação, SELIC do ajuizamento até 29/08/2024 e IPCA + Taxa Legal desde 30/08/2024.
 * Ação ajuizada depois desse marco não passa pela fase da SELIC.
 */
export function buildTrabalhistaRegime(ajuizamento: string): UpdateRegime {
  const marco = LEI_14905_PERIOD.startDate;
  const comSelic = ajuizamento < marco;
  const periods: RegimePeriod[] = [
    period({
      id: 'p1',
      label: 'Fase pré-judicial: IPCA-E + TRD (ADC 58; Lei nº 8.177/1991, art. 39)',
      endDate: dayBefore(ajuizamento),
      correctionIndex: 'IPCA_E',
      interestType: 'TR',
    }),
  ];
  if (comSelic) {
    periods.push(
      period({
        id: 'p2',
        label: 'Fase judicial: SELIC (ADC 58)',
        startDate: ajuizamento,
        endDate: dayBefore(marco),
        correctionIndex: 'SELIC',
        interestType: 'SELIC',
      })
    );
  }
  periods.push({ ...LEI_14905_PERIOD, id: 'p3', startDate: comSelic ? marco : ajuizamento });

  return {
    id: 'preset-trabalhista',
    name: `Trabalhista – ADC 58 (ação ajuizada em ${formatDate(ajuizamento)})`,
    description: [
      `Até ${formatDate(dayBefore(ajuizamento))}: IPCA-E + TRD (ADC 58 do STF; Lei nº 8.177/1991, art. 39, caput).`,
      comSelic ? `De ${formatDate(ajuizamento)} a 29/08/2024: SELIC, sem outro índice nem juros.` : '',
      `Desde ${formatDate(comSelic ? marco : ajuizamento)}: IPCA + Taxa Legal (Lei nº 14.905/2024; TST, SDI-1, E-ED-RR-713-03.2010.5.04.0029).`,
    ]
      .filter(Boolean)
      .join(' '),
    proRataMode: 'FULL_MONTH',
    includeStartMonth: true,
    includeEndMonth: false,
    defaultInterestStart: 'PARCEL_DATE',
    customInterestDate: '',
    periods,
  };
}
