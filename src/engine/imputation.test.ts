import { describe, expect, it } from 'vitest';
import type { IndicesDatabase, Parcel, UpdateRegime } from '../types/calculator';
import { runCalculation } from './calculator';
import { blankPeriod, buildFazendaRegime, cloneRegime, PRESET_REGIMES } from './presets';
import { createInitialState } from './state';

/** Séries sintéticas de 2018 a 2026, com variação que não se cancela */
const months: string[] = [];
for (let y = 2018; y <= 2026; y++) for (let m = 1; m <= 12; m++) months.push(`${y}-${String(m).padStart(2, '0')}`);
const serie = (base: number, amp: number) =>
  Object.fromEntries(months.map((ym, i) => [ym, Number((base + amp * Math.sin(i * 1.7)).toFixed(4))]));
const db: IndicesDatabase = {
  updatedAt: '2026-12-01T00:00:00Z',
  meta: {} as IndicesDatabase['meta'],
  series: {
    INPC: serie(0.4, 0.5),
    IPCA: serie(0.42, 0.4),
    IPCA_E: serie(0.41, 0.45),
    IGPM: serie(0.6, 1),
    SELIC: serie(0.85, 0.2),
    TAXA_LEGAL: serie(0.5, 0.2),
    POUPANCA: serie(0.45, 0.05),
  },
};

function calc(regime: UpdateRegime, parcels: Array<Partial<Parcel>>, method: 'ART_354' | 'PARALLEL', baseDate = '2026-11-10') {
  const st = createInitialState();
  st.regimes = [regime];
  st.defaultRegimeId = regime.id;
  st.caseInfo.baseDate = baseDate;
  st.caseInfo.citationDate = '2019-05-20';
  st.caseInfo.filingDate = '2019-04-01';
  st.fees = [];
  st.fines = [];
  st.paymentMethod = method;
  st.parcels = parcels.map((p, i) => ({
    id: `x${i}`,
    description: `x${i}`,
    category: 'PRINCIPAL',
    date: '2018-03-10',
    amount: 10000,
    regimeId: regime.id,
    ...p,
  }));
  return runCalculation(st, db);
}
const pay = (date: string, amount: number): Partial<Parcel> => ({ category: 'ABATIMENTO', date, amount });

const consolidated: UpdateRegime = {
  ...cloneRegime(PRESET_REGIMES[0]),
  name: 'juros + SELIC consolidada + IPCA',
  periods: [
    { ...blankPeriod('a', 'a'), endDate: '2021-12-08', correctionIndex: 'IPCA_E', interestType: 'POUPANCA' },
    { ...blankPeriod('b', 'b'), startDate: '2021-12-09', endDate: '2024-08-29', correctionIndex: 'SELIC', interestType: 'SELIC', selicBase: 'CONSOLIDATED' },
    { ...blankPeriod('c', 'c'), startDate: '2024-08-30', correctionIndex: 'IPCA', interestType: 'TAXA_LEGAL' },
  ],
};
const compound: UpdateRegime = {
  ...cloneRegime(PRESET_REGIMES[0]),
  name: 'juros e SELIC compostos',
  periods: [
    { ...blankPeriod('a', 'a'), endDate: '2022-06-30', correctionIndex: 'INPC', interestType: 'FIXED_MONTHLY', fixedInterestRate: 1, interestCapitalization: 'COMPOUND', compensatoryRateMonthly: 0.5 },
    { ...blankPeriod('b', 'b'), startDate: '2022-07-01', correctionIndex: 'SELIC', interestType: 'SELIC', selicAccumulation: 'COMPOUND', selicBase: 'CONSOLIDATED' },
  ],
};
const REGIMES: UpdateRegime[] = [
  ...PRESET_REGIMES,
  buildFazendaRegime({ devedor: 'ESTADO_MUNICIPIO', expedicao: '', criterioPrevio: 'SELIC' }),
  buildFazendaRegime({ devedor: 'UNIAO', expedicao: '2020-03-10', criterioPrevio: 'SELIC' }),
  consolidated,
  compound,
];

describe('art. 354: pagamento irrisório não altera o débito', () => {
  for (const base of REGIMES)
    for (const proRataMode of ['FULL_MONTH', 'PRO_RATA_DIE'] as const)
      for (const includeStartMonth of [true, false])
        for (const includeEndMonth of [true, false]) {
          if (proRataMode === 'PRO_RATA_DIE' && (!includeStartMonth || includeEndMonth)) continue;
          it(`${base.name} · ${proRataMode} · inicial ${includeStartMonth} · final ${includeEndMonth}`, () => {
            const r = { ...cloneRegime(base), proRataMode, includeStartMonth, includeEndMonth };
            const full = calc(r, [{}], 'PARALLEL').condenacaoLiquida;
            // inclui pagamento no mês da dívida, dois no mesmo mês e um no mês da data-base
            const dates = ['2018-03-25', '2020-06-15', '2020-06-28', '2023-06-15', '2025-06-15', '2026-11-05'];
            for (const d of dates) {
              expect(calc(r, [{}, pay(d, 0.0001)], 'ART_354').condenacaoLiquida / full).toBeCloseTo(1, 6);
            }
            const all = calc(r, [{}, ...dates.map((d) => pay(d, 0.0001))], 'ART_354');
            expect(all.condenacaoLiquida / full).toBeCloseTo(1, 6);
          });
        }
});

describe('art. 354: casos de borda', () => {
  const r = cloneRegime(PRESET_REGIMES[0]);
  it('dívida sem data continua no total', () => {
    const res = calc(r, [{}, { date: '', amount: 500 }, pay('2020-06-15', 100)], 'ART_354');
    const semDividaSemData = calc(r, [{}, pay('2020-06-15', 100)], 'ART_354');
    expect(res.condenacaoLiquida - semDividaSemData.condenacaoLiquida).toBeCloseTo(500, 6);
    expect(res.warnings.some((w) => w.includes('sem data'))).toBe(true);
  });
  it('pagamento posterior à data-base não reduz o débito nem aparece como se reduzisse', () => {
    const res = calc(r, [{}, pay('2026-12-15', 1000)], 'ART_354');
    expect(res.condenacaoLiquida).toBeCloseTo(calc(r, [{}], 'PARALLEL').condenacaoLiquida, 6);
    expect(res.parcelResults[1].signedSubtotal).toBe(0);
    expect(res.warnings.some((w) => w.includes('não imputado'))).toBe(true);
  });
  it('tabela, resumo e imputação fecham entre si', () => {
    const res = calc(r, [{}, { date: '2021-02-01', amount: 3000 }, pay('2020-06-15', 4000), pay('2023-01-10', 30000)], 'ART_354');
    const soma = res.parcelResults.reduce((a, p) => a + p.signedSubtotal, 0);
    expect(soma).toBeCloseTo(res.saldoBruto, 6);
    for (const row of res.imputation) expect(row.toInterest + row.toCapital + row.excess).toBeCloseTo(row.amount, 6);
  });
});

it('valor da causa: o mês da data-base não recebe SELIC quando a faixa tem índice anterior aos juros', () => {
  const r = { ...cloneRegime(PRESET_REGIMES[0]), includeEndMonth: true };
  r.periods = [{ ...r.periods[0], endDate: '' }];
  const st = createInitialState();
  st.regimes = [r];
  st.defaultRegimeId = r.id;
  st.caseInfo = { ...st.caseInfo, baseDate: '2020-03-10', filingDate: '2020-01-10', caseValue: 1000 };
  st.fines = [{ id: 'm', name: 'm', type: 'CUSTOM', enabled: true, rateOrAmount: 100, base: 'VALOR_CAUSA' }];
  const f = (ym: string) => 1 + db.series.INPC[ym] / 100;
  expect(runCalculation(st, db).totalFines).toBeCloseTo(1000 * f('2020-01') * f('2020-02') * f('2020-03'), 6);
});
