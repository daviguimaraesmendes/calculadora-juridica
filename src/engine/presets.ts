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
    id: 'preset-fazenda-ec113',
    name: 'Fazenda Pública – EC 113/2021 (IPCA-E + Poupança → SELIC)',
    description:
      'Até 08/12/2021: IPCA-E + juros da poupança (Tema 810 STF). A partir de 09/12/2021: SELIC englobada (art. 3º da EC 113/2021) sobre o valor consolidado (principal corrigido + juros), na linha do art. 22 da Res. CNJ 303/2019 (redação da Res. CNJ 448/2022).',
    proRataMode: 'FULL_MONTH',
    includeStartMonth: true,
    includeEndMonth: false,
    defaultInterestStart: 'CITACAO',
    customInterestDate: '',
    periods: [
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
        correctionIndex: 'SELIC',
        interestType: 'SELIC',
        selicBase: 'CONSOLIDATED',
      }),
    ],
  },
  {
    id: 'preset-fazenda-ec136',
    name: 'Fazenda Pública – EC 113/2021 → EC 136/2025 (IPCA + 2% a.a. ou SELIC, o menor)',
    description:
      'Até 08/12/2021: IPCA-E + juros da poupança (Tema 810 STF). De 09/12/2021 a 09/09/2025: SELIC englobada sobre o valor consolidado (EC 113/2021). A partir de 10/09/2025 (EC 136/2025): IPCA + juros simples de 2% a.a. sobre o principal corrigido, limitados à SELIC acumulada no mesmo intervalo – se a soma a superar, aplica-se a SELIC (Provimento CNJ 207/2025).',
    proRataMode: 'FULL_MONTH',
    includeStartMonth: true,
    includeEndMonth: false,
    defaultInterestStart: 'CITACAO',
    customInterestDate: '',
    periods: [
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
        endDate: '2025-09-09',
        correctionIndex: 'SELIC',
        interestType: 'SELIC',
        selicBase: 'CONSOLIDATED',
      }),
      period({
        id: 'p3',
        label: 'EC nº 136/2025 (IPCA + 2% a.a., teto SELIC)',
        startDate: '2025-09-10',
        correctionIndex: 'IPCA',
        interestType: 'FIXED_ANNUAL',
        fixedInterestRate: 2,
        capBySelic: true,
      }),
    ],
  },
  {
    id: 'preset-ec136-isolado',
    name: 'EC 136/2025 – IPCA + 2% a.a. ou SELIC, o menor (desde 10/09/2025)',
    description:
      'Regime isolado da EC 136/2025 para créditos ou trechos a partir de 10/09/2025: IPCA + juros simples de 2% a.a.; se a soma superar a SELIC acumulada no intervalo, aplica-se a SELIC. Antes de 10/09/2025 a parcela fica sem faixa (acrescente as faixas anteriores aplicáveis).',
    proRataMode: 'FULL_MONTH',
    includeStartMonth: true,
    includeEndMonth: false,
    defaultInterestStart: 'PARCEL_DATE',
    customInterestDate: '',
    periods: [
      period({
        id: 'p1',
        label: 'EC nº 136/2025 (IPCA + 2% a.a., teto SELIC)',
        startDate: '2025-09-10',
        correctionIndex: 'IPCA',
        interestType: 'FIXED_ANNUAL',
        fixedInterestRate: 2,
        capBySelic: true,
      }),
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
