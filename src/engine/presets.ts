import type { UpdateRegime } from '../types/calculator';

export const PRESET_REGIMES: UpdateRegime[] = [
  {
    id: 'preset-civel-lei-14905-inpc',
    name: 'Cível Geral – Transição Lei 14.905/2024 (INPC → IPCA + Taxa Legal)',
    description:
      'Até 29/08/2024: INPC + juros de 1% a.m. simples (CC/2002). A partir de 30/08/2024: IPCA + Taxa Legal (Lei nº 14.905/2024 / BCB 29543).',
    proRataMode: 'FULL_MONTH',
    defaultInterestStart: 'CITACAO',
    customInterestDate: '',
    periods: [
      {
        id: 'p1',
        label: 'CC/2002 anterior à Lei 14.905/2024',
        startDate: '',
        endDate: '2024-08-29',
        correctionIndex: 'INPC',
        ignoreDeflation: false,
        interestType: 'FIXED_MONTHLY',
        fixedInterestRate: 1.0,
        interestCapitalization: 'SIMPLE',
        compensatoryRateMonthly: 0,
      },
      {
        id: 'p2',
        label: 'Vigência Lei nº 14.905/2024 (art. 389 e 406 CC)',
        startDate: '2024-08-30',
        endDate: '',
        correctionIndex: 'IPCA',
        ignoreDeflation: false,
        interestType: 'TAXA_LEGAL',
        fixedInterestRate: 0,
        interestCapitalization: 'SIMPLE',
        compensatoryRateMonthly: 0,
      },
    ],
  },
  {
    id: 'preset-civel-lei-14905-ipcae',
    name: 'Cível / Federal – Transição Lei 14.905/2024 (IPCA-E → IPCA + Taxa Legal)',
    description:
      'Até 29/08/2024: IPCA-E + juros de 1% a.m. simples. A partir de 30/08/2024: IPCA + Taxa Legal (BCB 29543).',
    proRataMode: 'FULL_MONTH',
    defaultInterestStart: 'CITACAO',
    customInterestDate: '',
    periods: [
      {
        id: 'p1',
        label: 'Anterior à Lei 14.905/2024 (IPCA-E)',
        startDate: '',
        endDate: '2024-08-29',
        correctionIndex: 'IPCA_E',
        ignoreDeflation: false,
        interestType: 'FIXED_MONTHLY',
        fixedInterestRate: 1.0,
        interestCapitalization: 'SIMPLE',
        compensatoryRateMonthly: 0,
      },
      {
        id: 'p2',
        label: 'Vigência Lei nº 14.905/2024',
        startDate: '2024-08-30',
        endDate: '',
        correctionIndex: 'IPCA',
        ignoreDeflation: false,
        interestType: 'TAXA_LEGAL',
        fixedInterestRate: 0,
        interestCapitalization: 'SIMPLE',
        compensatoryRateMonthly: 0,
      },
    ],
  },
  {
    id: 'preset-fazenda-ec113',
    name: 'Fazenda Pública – EC 113/2021 (IPCA-E + Poupança → SELIC)',
    description:
      'Até 08/12/2021: IPCA-E + juros da poupança (Tema 810 STF). A partir de 09/12/2021: SELIC englobada (art. 3º da EC 113/2021).',
    proRataMode: 'FULL_MONTH',
    defaultInterestStart: 'CITACAO',
    customInterestDate: '',
    periods: [
      {
        id: 'p1',
        label: 'Tema 810 STF / Lei 11.960/2009',
        startDate: '',
        endDate: '2021-12-08',
        correctionIndex: 'IPCA_E',
        ignoreDeflation: false,
        interestType: 'POUPANCA',
        fixedInterestRate: 0,
        interestCapitalization: 'SIMPLE',
        compensatoryRateMonthly: 0,
      },
      {
        id: 'p2',
        label: 'EC nº 113/2021 (SELIC englobada)',
        startDate: '2021-12-09',
        endDate: '',
        correctionIndex: 'SELIC',
        ignoreDeflation: false,
        interestType: 'SELIC',
        fixedInterestRate: 0,
        interestCapitalization: 'SIMPLE',
        compensatoryRateMonthly: 0,
      },
    ],
  },
  {
    id: 'preset-somente-correcao-inpc',
    name: 'Apenas Correção Monetária – INPC (Custas / Ressarcimentos)',
    description:
      'Atualização monetária pura pelo INPC (IBGE), sem incidência de juros moratórios.',
    proRataMode: 'FULL_MONTH',
    defaultInterestStart: 'PARCEL_DATE',
    customInterestDate: '',
    periods: [
      {
        id: 'p1',
        label: 'INPC sem juros',
        startDate: '',
        endDate: '',
        correctionIndex: 'INPC',
        ignoreDeflation: false,
        interestType: 'NONE',
        fixedInterestRate: 0,
        interestCapitalization: 'SIMPLE',
        compensatoryRateMonthly: 0,
      },
    ],
  },
  {
    id: 'preset-selic-pura',
    name: 'SELIC Pura (Tributário / Art. 406 – Tema 1368 STJ)',
    description:
      'Taxa SELIC mensal acumulada (BCB 4390), englobando correção monetária e juros sem cumulação.',
    proRataMode: 'FULL_MONTH',
    defaultInterestStart: 'PARCEL_DATE',
    customInterestDate: '',
    periods: [
      {
        id: 'p1',
        label: 'SELIC englobada',
        startDate: '',
        endDate: '',
        correctionIndex: 'SELIC',
        ignoreDeflation: false,
        interestType: 'SELIC',
        fixedInterestRate: 0,
        interestCapitalization: 'SIMPLE',
        compensatoryRateMonthly: 0,
      },
    ],
  },
  {
    id: 'preset-contratual-igpm',
    name: 'Contratual – IGP-M + 1% a.m.',
    description:
      'Correção pelo IGP-M (FGV) cumulada com juros moratórios de 1% ao mês simples.',
    proRataMode: 'FULL_MONTH',
    defaultInterestStart: 'PARCEL_DATE',
    customInterestDate: '',
    periods: [
      {
        id: 'p1',
        label: 'IGP-M + 1% a.m.',
        startDate: '',
        endDate: '',
        correctionIndex: 'IGPM',
        ignoreDeflation: true,
        interestType: 'FIXED_MONTHLY',
        fixedInterestRate: 1.0,
        interestCapitalization: 'SIMPLE',
        compensatoryRateMonthly: 0,
      },
    ],
  },
];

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
