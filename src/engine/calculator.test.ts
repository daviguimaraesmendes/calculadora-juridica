import { describe, expect, it } from 'vitest';
import {
  calculateSingleAmount,
  computeRraMonths,
  formatRraMonths,
  isThirteenthParcel,
  makeCalcContext,
  runCalculation,
} from './calculator';
import { divisorToReal, currencyAt } from './currency';
import {
  copyFromCloud,
  createInitialState,
  DEFAULT_SECTION_ORDER,
  duplicateWithNewId,
  normalizeSectionOrder,
  normalizeState,
  stripIdentity,
} from './state';
import { blankPeriod, buildFazendaRegime, PRESET_REGIMES, prazoConstitucional } from './presets';
import { parseDateToken, parseMoney, parsePercent } from '../utils/parse';
import { extractFromLines, indexNumbersToRates } from './importers';
import { buildExportRows, usedRegimes } from './exporters';
import type { IndicesDatabase, UpdateRegime } from '../types/calculator';

const db: IndicesDatabase = {
  updatedAt: '2026-01-01T00:00:00Z',
  meta: {} as IndicesDatabase['meta'],
  series: {
    IPCA: { '2024-01': 1, '2024-02': 2, '2024-03': 0.5, '2024-04': 1 },
    SELIC: { '2024-01': 1, '2024-02': 1, '2024-03': 1, '2024-04': 1 },
    INPC: { '2024-01': 0.5, '2024-02': 0.5, '2024-03': 0.5, '2024-04': 0.5 },
  },
};

function regime(partial: Partial<UpdateRegime> & { periods: UpdateRegime['periods'] }): UpdateRegime {
  return {
    id: 'r',
    name: 'teste',
    description: '',
    proRataMode: 'FULL_MONTH',
    includeStartMonth: true,
    includeEndMonth: false,
    defaultInterestStart: 'PARCEL_DATE',
    customInterestDate: '',
    ...partial,
  };
}

const ipcaOnly = regime({ periods: [{ ...blankPeriod('p', 'IPCA'), interestType: 'NONE' }] });

describe('mês cheio', () => {
  it('não aplica índice quando parcela e data-base estão no mesmo mês', () => {
    const r = calculateSingleAmount(1000, '2024-02-05', '2024-02-28', '2024-02-05', ipcaOnly, makeCalcContext(db, []));
    expect(r.correctedAmount).toBeCloseTo(1000, 8);
  });

  it('aplica do mês da parcela ao mês anterior à data-base', () => {
    const r = calculateSingleAmount(1000, '2024-01-10', '2024-04-05', '2024-01-10', ipcaOnly, makeCalcContext(db, []));
    expect(r.correctedAmount).toBeCloseTo(1000 * 1.01 * 1.02 * 1.005, 6);
    expect(r.months).toHaveLength(3);
  });

  it('respeita as opções de incluir/excluir mês inicial e final', () => {
    const reg = { ...ipcaOnly, includeStartMonth: false, includeEndMonth: true };
    const r = calculateSingleAmount(1000, '2024-01-10', '2024-04-05', '2024-01-10', reg, makeCalcContext(db, []));
    expect(r.correctedAmount).toBeCloseTo(1000 * 1.02 * 1.005 * 1.01, 6);
  });
});

describe('pro rata die', () => {
  it('conta (data final − data inicial) dias no mesmo mês', () => {
    const reg = { ...ipcaOnly, proRataMode: 'PRO_RATA_DIE' as const };
    const r = calculateSingleAmount(1000, '2024-01-01', '2024-01-31', '2024-01-01', reg, makeCalcContext(db, []));
    expect(r.months[0].weight).toBeCloseTo(30 / 31, 10);
    expect(r.correctedAmount).toBeCloseTo(1000 * Math.pow(1.01, 30 / 31), 8);
  });

  it('juros começam no dia exato do termo inicial', () => {
    const reg = regime({
      proRataMode: 'PRO_RATA_DIE',
      periods: [{ ...blankPeriod('p', 'x'), correctionIndex: 'NONE', interestType: 'FIXED_MONTHLY', fixedInterestRate: 1 }],
    });
    // juros desde 16/02 (fev/2024 = 29 dias): 13 dias em fevereiro + março inteiro
    const r = calculateSingleAmount(1000, '2024-01-01', '2024-03-31', '2024-02-16', reg, makeCalcContext(db, []));
    expect(r.interestAmount).toBeCloseTo(1000 * 0.01 * (13 / 29 + 1), 6);
  });
});

describe('juros', () => {
  it('juros simples de 1% a.m. desde o termo inicial', () => {
    const reg = regime({
      periods: [{ ...blankPeriod('p', 'x'), correctionIndex: 'NONE', interestType: 'FIXED_MONTHLY', fixedInterestRate: 1 }],
    });
    const r = calculateSingleAmount(1000, '2024-01-10', '2024-04-05', '2024-02-20', reg, makeCalcContext(db, []));
    expect(r.interestAmount).toBeCloseTo(20, 8); // fev e mar
  });

  it('percentual da série de juros', () => {
    const reg = regime({
      periods: [{ ...blankPeriod('p', 'x'), correctionIndex: 'NONE', interestType: 'SELIC_NAO', interestPercentOfSeries: 70 }],
    });
    reg.periods[0].interestType = 'INPC';
    const r = calculateSingleAmount(1000, '2024-01-10', '2024-03-05', '2024-01-10', reg, makeCalcContext(db, []));
    expect(r.interestAmount).toBeCloseTo(1000 * 0.0035 * 2, 8);
  });
});

describe('SELIC', () => {
  const selic = (extra = {}) =>
    regime({ periods: [{ ...blankPeriod('p', 'S'), correctionIndex: 'SELIC', interestType: 'SELIC', ...extra }] });

  it('soma simples das taxas mensais', () => {
    const r = calculateSingleAmount(1000, '2024-01-10', '2024-04-05', '2024-01-10', selic(), makeCalcContext(db, []));
    expect(r.subtotal).toBeCloseTo(1030, 8);
  });

  it('acumulação composta opcional', () => {
    const r = calculateSingleAmount(1000, '2024-01-10', '2024-04-05', '2024-01-10', selic({ selicAccumulation: 'COMPOUND' }), makeCalcContext(db, []));
    expect(r.subtotal).toBeCloseTo(1000 * 1.01 ** 3, 8);
  });

  it('corrige por outro índice antes do termo inicial dos juros', () => {
    const r = calculateSingleAmount(
      1000,
      '2024-01-10',
      '2024-04-05',
      '2024-03-01',
      selic({ preInterestCorrection: 'IPCA' }),
      makeCalcContext(db, [])
    );
    // jan e fev por IPCA; mar por SELIC
    expect(r.subtotal).toBeCloseTo(1000 * 1.01 * 1.02 * 1.01, 6);
  });

  it('incide sobre o valor consolidado quando configurado', () => {
    const reg = regime({
      periods: [
        { ...blankPeriod('a', 'antes'), endDate: '2024-02-10', correctionIndex: 'NONE', interestType: 'FIXED_MONTHLY', fixedInterestRate: 1 },
        { ...blankPeriod('b', 'depois'), startDate: '2024-02-11', correctionIndex: 'SELIC', interestType: 'SELIC', selicBase: 'CONSOLIDATED' },
      ],
    });
    const r = calculateSingleAmount(1000, '2024-01-10', '2024-04-05', '2024-01-10', reg, makeCalcContext(db, []));
    // jan: juros 1% (10); fev e mar: SELIC 2% sobre 1010
    expect(r.subtotal).toBeCloseTo(1000 + 10 + 1010 * 0.02, 8);
  });
});

describe('séries personalizadas e taxa fixa', () => {
  it('usa série personalizada como índice de correção', () => {
    const reg = regime({ periods: [{ ...blankPeriod('p', 'c'), correctionIndex: 'custom:minha', interestType: 'NONE' }] });
    const ctx = makeCalcContext(db, [{ id: 'minha', name: 'Minha', description: '', values: { '2024-01': 10, '2024-02': 10 } }]);
    const r = calculateSingleAmount(100, '2024-01-01', '2024-03-01', '2024-01-01', reg, ctx);
    expect(r.correctedAmount).toBeCloseTo(121, 8);
  });

  it('taxa fixa anual de correção vira mensal equivalente', () => {
    const reg = regime({
      periods: [{ ...blankPeriod('p', 'c'), correctionIndex: 'FIXED', fixedCorrectionRate: 12, fixedCorrectionUnit: 'ANNUAL', interestType: 'NONE' }],
    });
    const r = calculateSingleAmount(100, '2024-01-01', '2025-01-01', '2024-01-01', reg, makeCalcContext(db, []));
    expect(r.correctedAmount).toBeCloseTo(112, 6);
  });

  it('registra competências sem índice e lacunas de faixa', () => {
    const reg = regime({ periods: [{ ...blankPeriod('p', 'c'), startDate: '2024-03-01', interestType: 'NONE' }] });
    const ctx = makeCalcContext(db, []);
    const r = calculateSingleAmount(100, '2024-01-01', '2024-07-01', '2024-01-01', reg, ctx);
    expect(r.warnings.some((w) => w.includes('sem faixa'))).toBe(true);
    expect(Array.from(ctx.missing.get('IPCA') || [])).toEqual(['2024-05', '2024-06']);
  });
});

describe('moedas anteriores ao Real', () => {
  it('converte Cruzeiro Real e Cruzado Novo', () => {
    expect(divisorToReal('1994-06-30')).toBe(2750);
    expect(divisorToReal('1993-07-15')).toBe(2750 * 1000);
    // NCz$ → Cr$ (1990) é 1:1
    expect(divisorToReal('1989-06-01')).toBe(2750 * 1000);
    expect(divisorToReal('1987-01-01')).toBe(2750 * 1000 * 1000);
    expect(divisorToReal('1994-07-01')).toBe(1);
    expect(currencyAt('1987-01-01').symbol).toBe('Cz$');
  });

  it('runCalculation converte a parcela antiga', () => {
    const st = createInitialState();
    st.caseInfo.baseDate = '1994-07-01';
    st.regimes = [ipcaOnly];
    st.defaultRegimeId = 'r';
    st.parcels = [{ id: 'x', description: 'antiga', category: 'PRINCIPAL', date: '1994-06-30', amount: 2750, regimeId: 'r' }];
    const res = runCalculation(st, { ...db, series: { IPCA: { '1994-06': 0 } } });
    expect(res.parcelResults[0].amountInReais).toBeCloseTo(1, 10);
    expect(res.parcelResults[0].originalCurrency).toBe('CR$');
  });
});

describe('parsers', () => {
  it('valores monetários', () => {
    expect(parseMoney('1.234,56')).toBe(1234.56);
    expect(parseMoney('1234.56')).toBe(1234.56);
    expect(parseMoney('1,234.56')).toBe(1234.56);
    expect(parseMoney('15000,00')).toBe(15000);
    expect(parseMoney('1.500')).toBe(1500);
    expect(parseMoney('R$ 2.500,00')).toBe(2500);
    expect(parseMoney('(1.000,00)')).toBe(-1000);
    expect(parseMoney('-1.000,00')).toBe(-1000);
    expect(parseMoney('abc')).toBeNull();
  });

  it('datas', () => {
    expect(parseDateToken('10/01/2023')).toBe('2023-01-10');
    expect(parseDateToken('01/2023')).toBe('2023-01-01');
    expect(parseDateToken('jan/2023')).toBe('2023-01-01');
    expect(parseDateToken('março de 2024')).toBe('2024-03-01');
    expect(parseDateToken('2023-02-31')).toBeNull();
    expect(parseDateToken(45000)).toBe('2023-03-15');
  });

  it('linhas de PDF', () => {
    const out = extractFromLines(
      [
        'DEMONSTRATIVO DE CÁLCULO',
        '10/01/2023  Aluguel janeiro  R$ 2.500,00  1,0234  2.558,50',
        '10/02/2023  Aluguel fevereiro  2.500,00  1,0200  2.550,00',
        'TOTAL  15/03/2023  5.108,50',
      ],
      { valueOrdinal: 1, skipTotals: true }
    );
    expect(out.rows.map((r) => [r.date, r.value])).toEqual([
      ['2023-01-10', 2500],
      ['2023-02-10', 2500],
    ]);
  });

  it('número-índice em variação', () => {
    const r = indexNumbersToRates([
      { ym: '2024-01', value: 100 },
      { ym: '2024-02', value: 101 },
    ]);
    expect(r['2024-02']).toBeCloseTo(1, 6);
  });
});

describe('teto pela SELIC (EC 136/2025)', () => {
  const capRegime = regime({
    periods: [
      {
        ...blankPeriod('p', 'EC 136'),
        correctionIndex: 'IPCA',
        interestType: 'FIXED_ANNUAL',
        fixedInterestRate: 2,
        capBySelic: true,
      },
    ],
  });

  it('mantém IPCA + 2% a.a. quando a soma fica abaixo da SELIC', () => {
    const lowIpca: IndicesDatabase = {
      ...db,
      series: { ...db.series, IPCA: { '2024-01': 0.2, '2024-02': 0.2, '2024-03': 0.2 } },
    };
    const r = calculateSingleAmount(1000, '2024-01-10', '2024-04-05', '2024-01-10', capRegime, makeCalcContext(lowIpca, []));
    const corr = 1000 * 1.002 ** 3;
    expect(r.subtotal).toBeCloseTo(corr + corr * (2 / 12 / 100) * 3, 6);
    expect(r.notes[0]).toContain('mantidos');
  });

  it('aplica a SELIC quando IPCA + 2% a.a. a supera', () => {
    // IPCA jan–mar = 1 + 2 + 0,5 = 3,5% (> SELIC 3%)
    const r = calculateSingleAmount(1000, '2024-01-10', '2024-04-05', '2024-01-10', capRegime, makeCalcContext(db, []));
    expect(r.subtotal).toBeCloseTo(1030, 6);
    expect(r.interestAmount).toBeCloseTo(0, 8);
    expect(r.months.every((m) => m.correctionIndex === 'SELIC')).toBe(true);
    expect(r.notes[0]).toContain('aplicada a SELIC');
  });

  it('compara só o período da faixa e preserva a faixa anterior', () => {
    const reg = regime({
      periods: [
        { ...blankPeriod('a', 'antes'), endDate: '2024-02-09', correctionIndex: 'INPC', interestType: 'NONE' },
        { ...capRegime.periods[0], id: 'b', startDate: '2024-02-10' },
      ],
    });
    const r = calculateSingleAmount(1000, '2024-01-10', '2024-04-05', '2024-01-10', reg, makeCalcContext(db, []));
    // jan por INPC (0,5%); fev–mar: IPCA 2,5% + juros 0,33% > SELIC 2% → SELIC sobre o principal corrigido
    expect(r.subtotal).toBeCloseTo(1005 * 1.02, 6);
  });
});

describe('Fazenda Pública: EC 136/2025 só após a expedição', () => {
  const meses = ['2025-06', '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12'];
  const serie = (v: number) => Object.fromEntries(meses.map((m) => [m, v]));
  const fazDb: IndicesDatabase = {
    ...db,
    series: { IPCA: serie(0.2), IPCA_E: serie(0.3), SELIC: serie(1), POUPANCA: serie(0.5) },
  };
  const calc = (r: UpdateRegime) =>
    calculateSingleAmount(1000, '2025-06-01', '2026-01-05', '2025-06-01', r, makeCalcContext(fazDb, []));
  const indices = (r: UpdateRegime) => calc(r).months.map((m) => m.correctionIndex);

  it('sem expedição, a SELIC segue até a data-base e a EC 136 não entra', () => {
    const r = buildFazendaRegime({ devedor: 'UNIAO', expedicao: '', criterioPrevio: 'SELIC' });
    expect(r.periods.some((p) => p.capBySelic)).toBe(false);
    expect(r.description).toContain('Tema 1.484');
    expect(calc(r).subtotal).toBeCloseTo(1070, 6);
  });

  it('com expedição, a EC 136 começa no mês dela', () => {
    const r = buildFazendaRegime({ devedor: 'UNIAO', expedicao: '2025-11-03', criterioPrevio: 'SELIC', requisitorio: 'RPV' });
    expect(indices(r)).toEqual(['SELIC', 'SELIC', 'SELIC', 'SELIC', 'SELIC', 'IPCA', 'IPCA']);
    // Provimento CNJ 207/2025, art. 2º: IPCA sobre principal e juros somados; 2% a.a. só sobre o principal
    const ipca = 1.002 ** 2;
    expect(calc(r).subtotal).toBeCloseTo(1050 * ipca + 1000 * ipca * (2 / 12 / 100) * 2, 6);
  });

  it('expedido antes do marco: União desde setembro, demais entes desde agosto', () => {
    // RPV não tem o prazo do art. 100, § 5º
    const opts = { expedicao: '2024-05-10', criterioPrevio: 'SELIC' as const, requisitorio: 'RPV' as const };
    const uniao = buildFazendaRegime({ ...opts, devedor: 'UNIAO' });
    const estado = buildFazendaRegime({ ...opts, devedor: 'ESTADO_MUNICIPIO' });
    expect(uniao.periods).toHaveLength(3);
    expect(indices(uniao).indexOf('IPCA')).toBe(3);
    expect(indices(estado).indexOf('IPCA')).toBe(2);
    expect(uniao.description).not.toContain('Tema 1.484');
  });

  it('o critério anterior à expedição é o escolhido', () => {
    const opts = { devedor: 'ESTADO_MUNICIPIO' as const, expedicao: '2025-11-20' };
    // Expedição depois do dia 15: novembro ainda segue o critério anterior
    expect(indices(buildFazendaRegime({ ...opts, criterioPrevio: 'LEGISLACAO' }))).toEqual([
      'SELIC', 'SELIC', 'IPCA_E', 'IPCA_E', 'IPCA_E', 'IPCA_E', 'IPCA',
    ]);
    const extensao = buildFazendaRegime({ ...opts, criterioPrevio: 'EC136' });
    expect(extensao.periods[2].label).toContain('pendente');
    expect(indices(extensao)).toEqual(['SELIC', 'SELIC', 'IPCA', 'IPCA', 'IPCA', 'IPCA', 'IPCA']);
  });

  it('as faixas são contínuas e nenhum modelo pronto aplica a EC 136 sem perguntar', () => {
    for (const devedor of ['UNIAO', 'ESTADO_MUNICIPIO'] as const)
      for (const expedicao of ['', '2020-01-10', '2025-08-20', '2025-09-01', '2026-02-10'])
        for (const criterioPrevio of ['SELIC', 'LEGISLACAO', 'EC136'] as const)
          for (const requisitorio of ['PRECATORIO', 'RPV'] as const) {
            const { periods } = buildFazendaRegime({ devedor, expedicao, criterioPrevio, requisitorio });
            expect(periods[0].startDate).toBe('');
            expect(new Set(periods.map((p) => p.id)).size).toBe(periods.length);
            expect(periods[periods.length - 1].endDate).toBe('');
            for (let i = 1; i < periods.length; i++) {
              const seguinte = new Date(`${periods[i - 1].endDate}T12:00:00Z`);
              seguinte.setUTCDate(seguinte.getUTCDate() + 1);
              expect(periods[i].startDate).toBe(seguinte.toISOString().slice(0, 10));
            }
          }
    expect(PRESET_REGIMES.some((r) => r.periods.some((p) => p.capBySelic))).toBe(false);
  });
});

describe('prazo constitucional do precatório (CF, art. 100, § 5º)', () => {
  const YM = (de: number, ate: number) => {
    const out: string[] = [];
    for (let y = de; y <= ate; y++) for (let m = 1; m <= 12; m++) out.push(`${y}-${String(m).padStart(2, '0')}`);
    return out;
  };
  const serie = (v: number) => Object.fromEntries(YM(2020, 2029).map((m) => [m, v]));
  const longDb: IndicesDatabase = {
    ...db,
    series: { IPCA: serie(0.3), IPCA_E: serie(0.4), SELIC: serie(1), POUPANCA: serie(0.5) },
  };
  const run = (r: UpdateRegime, de: string, ate: string) =>
    calculateSingleAmount(1000, de, ate, de, r, makeCalcContext(longDb, []));

  it('vai da expedição ao fim do exercício seguinte à data-limite vigente em cada ano', () => {
    expect(prazoConstitucional('2020-07-01')).toEqual({ inicio: '2020-07-01', fim: '2021-12-31' });
    expect(prazoConstitucional('2021-07-02')).toEqual({ inicio: '2021-07-02', fim: '2023-12-31' });
    expect(prazoConstitucional('2025-04-02')).toEqual({ inicio: '2025-04-02', fim: '2026-12-31' });
    expect(prazoConstitucional('2025-04-03')).toEqual({ inicio: '2025-04-03', fim: '2027-12-31' });
    expect(prazoConstitucional('2026-02-02')).toEqual({ inicio: '2026-02-02', fim: '2028-12-31' });
  });

  it('só IPCA da expedição ao fim do prazo; IPCA + 2% depois dele', () => {
    const r = buildFazendaRegime({ devedor: 'ESTADO_MUNICIPIO', expedicao: '2025-11-03', criterioPrevio: 'SELIC' });
    const c = run(r, '2025-11-03', '2028-03-05');
    const com = c.months.filter((m) => m.interestRate > 0).map((m) => m.month);
    expect(com).toEqual(['2028-01', '2028-02']);
    expect(c.months).toHaveLength(28);
    expect(c.subtotal).toBeCloseTo(1000 * 1.003 ** 28 * (1 + (2 * 2) / 12 / 100), 6);
  });

  it('antes do marco, o prazo segue o IPCA-E, sem SELIC (Tema 1.335)', () => {
    const r = buildFazendaRegime({ devedor: 'UNIAO', expedicao: '2024-03-10', criterioPrevio: 'SELIC' });
    const idx = new Map(run(r, '2024-01-01', '2026-03-05').months.map((m) => [m.month, `${m.correctionIndex}/${m.interestType}`]));
    expect(idx.get('2024-02')).toBe('SELIC/SELIC');
    expect(idx.get('2024-03')).toBe('IPCA_E/NONE');
    expect(idx.get('2024-04')).toBe('IPCA_E/NONE');
    expect(idx.get('2025-08')).toBe('IPCA_E/NONE');
    expect(idx.get('2025-09')).toBe('IPCA/NONE');
    expect(idx.get('2025-12')).toBe('IPCA/NONE');
    expect(idx.get('2026-01')).toBe('IPCA/FIXED_ANNUAL');
  });

  it('a RPV não tem esse prazo', () => {
    const r = buildFazendaRegime({ devedor: 'UNIAO', expedicao: '2026-01-10', criterioPrevio: 'SELIC', requisitorio: 'RPV' });
    expect(r.periods.some((p) => p.label.includes('Prazo constitucional'))).toBe(false);
    expect(r.name).toContain('RPV');
  });
});

describe('base da SELIC quando o teto se aplica', () => {
  const faixas = (capSelicBase?: 'PRINCIPAL' | 'CONSOLIDATED') =>
    regime({
      periods: [
        { ...blankPeriod('a', 'a'), endDate: '2024-01-31', correctionIndex: 'NONE', interestType: 'SELIC', selicBase: 'CONSOLIDATED' },
        { ...blankPeriod('b', 'b'), startDate: '2024-02-01', endDate: '2024-02-29', correctionIndex: 'NONE', interestType: 'FIXED_MONTHLY', fixedInterestRate: 10 },
        { ...blankPeriod('c', 'c'), startDate: '2024-03-01', correctionIndex: 'IPCA', interestType: 'FIXED_ANNUAL', fixedInterestRate: 24, capBySelic: true, capSelicBase },
      ],
    });
  const total = (b?: 'PRINCIPAL' | 'CONSOLIDATED') =>
    calculateSingleAmount(1000, '2024-01-01', '2024-04-05', '2024-01-01', faixas(b), makeCalcContext(db, []));

  it('só o principal, ou o principal e os juros anteriores sem a SELIC vencida', () => {
    // jan: SELIC 1% = 10; fev: juros de 10% = 100; mar: teto, SELIC de 1%
    expect(total('PRINCIPAL').subtotal).toBeCloseTo(1000 + 10 + 100 + 10, 6);
    expect(total('CONSOLIDATED').subtotal).toBeCloseTo(1000 + 10 + 100 + 11, 6);
    expect(total('PRINCIPAL').notes[0]).toContain('só sobre o principal');
    const { months } = total('CONSOLIDATED');
    expect(months[months.length - 1].correctedBalance).toBeCloseTo(1021, 6);
  });

  it('na Fazenda Pública, a base é a consolidada para todos os entes', () => {
    for (const devedor of ['UNIAO', 'ESTADO_MUNICIPIO'] as const) {
      const { periods } = buildFazendaRegime({ devedor, expedicao: '2025-11-03', criterioPrevio: 'SELIC' });
      const comTeto = periods.filter((p) => p.capBySelic);
      expect(comTeto).toHaveLength(1);
      expect(comTeto[0].startDate).toBe('2028-01-01');
      expect(comTeto.every((p) => p.capSelicBase === 'CONSOLIDATED')).toBe(true);
    }
  });

  it('cálculo salvo sem a base reabre sem ela', () => {
    const st = createInitialState();
    const abrir = (b?: 'PRINCIPAL') => normalizeState({ ...st, regimes: [faixas(b)] }).regimes[0].periods[2].capSelicBase;
    expect(abrir()).toBeUndefined();
    expect(abrir('PRINCIPAL')).toBe('PRINCIPAL');
  });
});

describe('multas e honorários sobre o valor da causa', () => {
  const base = () => {
    const st = createInitialState();
    st.caseInfo.baseDate = '2024-04-05';
    st.caseInfo.caseValue = 10000;
    st.caseInfo.filingDate = '2024-01-10';
    st.regimes = [ipcaOnly];
    st.defaultRegimeId = 'r';
    st.parcels = [{ id: 'x', description: 'p', category: 'PRINCIPAL', date: '2024-01-10', amount: 1000, regimeId: 'r' }];
    st.fees = [];
    return st;
  };

  it('atualiza o valor da causa pelo índice escolhido desde o ajuizamento', () => {
    const st = base();
    st.fines = [
      { id: 'f', name: 'Má-fé', type: 'ART_81_MA_FE', enabled: true, rateOrAmount: 5, base: 'VALOR_CAUSA', caseValueCorrection: 'INPC' },
    ];
    const res = runCalculation(st, db);
    expect(res.finesResults[0].baseAmount).toBeCloseTo(10000 * 1.005 ** 3, 6);
    expect(res.finesResults[0].amount).toBeCloseTo(10000 * 1.005 ** 3 * 0.05, 6);
  });

  it('sem correção mantém o valor nominal', () => {
    const st = base();
    st.fines = [
      { id: 'f', name: 'Má-fé', type: 'ART_81_MA_FE', enabled: true, rateOrAmount: 5, base: 'VALOR_CAUSA', caseValueCorrection: 'NONE' },
    ];
    expect(runCalculation(st, db).finesResults[0].amount).toBeCloseTo(500, 8);
  });

  it('regime padrão corrige sem acrescentar juros', () => {
    const st = base();
    st.regimes = [
      regime({ periods: [{ ...blankPeriod('p', 'x'), correctionIndex: 'IPCA', interestType: 'FIXED_MONTHLY', fixedInterestRate: 1 }] }),
    ];
    st.fines = [
      { id: 'f', name: 'Má-fé', type: 'ART_81_MA_FE', enabled: true, rateOrAmount: 10, base: 'VALOR_CAUSA', caseValueCorrection: '' },
    ];
    expect(runCalculation(st, db).finesResults[0].baseAmount).toBeCloseTo(10000 * 1.01 * 1.02 * 1.005, 6);
  });

  it('multa marcada integra a base dos honorários sobre a condenação', () => {
    const st = base();
    st.fines = [
      { id: 'f', name: 'Multa', type: 'CUSTOM', enabled: true, rateOrAmount: 300, base: 'VALOR_FIXO', includeInFeeBase: true },
      { id: 'g', name: 'Outra', type: 'CUSTOM', enabled: true, rateOrAmount: 200, base: 'VALOR_FIXO' },
    ];
    st.fees = [
      {
        id: 'h',
        name: 'Sucumbência',
        enabled: true,
        mode: 'PERCENTAGE',
        rateOrAmount: 10,
        base: 'CONDENACAO_TOTAL',
        splits: [{ id: 's', partyName: 'Executado', role: 'EXECUTADO', sharePercent: 100 }],
      },
    ];
    const res = runCalculation(st, db);
    const principal = res.principalTotal;
    expect(res.feesResults[0].baseAmount).toBeCloseTo(principal + 300, 6);
  });
});

describe('abatimentos (pagamentos parciais)', () => {
  const setup = (payAmount: number, method: 'PARALLEL' | 'ART_354', extra: any[] = []) => {
    const st = createInitialState();
    st.caseInfo.baseDate = '2024-04-05';
    st.regimes = [
      regime({ periods: [{ ...blankPeriod('p', 'x'), correctionIndex: 'NONE', interestType: 'FIXED_MONTHLY', fixedInterestRate: 1 }] }),
    ];
    st.defaultRegimeId = 'r';
    st.fees = [];
    st.fines = [];
    st.paymentMethod = method;
    st.parcels = [
      { id: 'd', description: 'débito', category: 'PRINCIPAL', date: '2024-01-10', amount: 1000, regimeId: 'r' },
      { id: 'p', description: 'pagamento', category: 'ABATIMENTO', date: '2024-03-10', amount: payAmount, regimeId: 'r' },
      ...extra,
    ];
    return runCalculation(st, db);
  };

  it('em paralelo: atualiza o pagamento e deduz do saldo', () => {
    const res = setup(15, 'PARALLEL');
    expect(res.condenacaoLiquida).toBeCloseTo(1030 - 15 * 1.01, 8);
  });

  it('art. 354: pagamento menor que os juros vencidos só abate juros', () => {
    const res = setup(15, 'ART_354');
    // em 10/03: capital 1000 + juros 20; paga 15 de juros; restam 5 de juros + 1% de março sobre 1000
    expect(res.condenacaoLiquida).toBeCloseTo(1015, 8);
    expect(res.imputation[0].toInterest).toBeCloseTo(15, 8);
    expect(res.imputation[0].toCapital).toBeCloseTo(0, 8);
    expect(res.principalTotal).toBeCloseTo(1030, 8);
  });

  it('art. 354: excedente aos juros abate o capital', () => {
    const res = setup(520, 'ART_354');
    expect(res.imputation[0].toCapital).toBeCloseTo(500, 8);
    expect(res.condenacaoLiquida).toBeCloseTo(505, 8);
    expect(res.parcelResults[1].subtotal).toBeCloseTo(1030 - 505, 8);
  });

  it('art. 354: pagamento acima do débito vira crédito do devedor', () => {
    const res = setup(2000, 'ART_354');
    expect(res.imputation[0].excess).toBeCloseTo(980, 8);
    expect(res.saldoBruto).toBeCloseTo(-980 * 1.01, 8);
  });

  it('art. 354: dívida que vence depois do pagamento não é alcançada', () => {
    const res = setup(1500, 'ART_354', [
      { id: 'e', description: 'posterior', category: 'PRINCIPAL', date: '2024-03-20', amount: 100, regimeId: 'r' },
    ]);
    // 1500 quita 1020 vencidos; excedente 480 vira crédito (atualizado 1% em março); a parcela de 20/03 segue íntegra
    expect(res.imputation[0].excess).toBeCloseTo(480, 8);
    expect(res.saldoBruto).toBeCloseTo(100 * 1.01 - 480 * 1.01, 8);
  });
});

describe('imputação com SELIC englobada', () => {
  it('SELIC acumulada é juros vencidos; o capital não passa a render sobre ela', () => {
    const st = createInitialState();
    st.caseInfo.baseDate = '2024-04-05';
    st.regimes = [
      regime({
        periods: [
          { ...blankPeriod('a', 'SELIC'), endDate: '2024-02-14', correctionIndex: 'SELIC', interestType: 'SELIC', preInterestCorrection: 'INPC' },
          { ...blankPeriod('b', 'IPCA + 1%'), startDate: '2024-02-15', correctionIndex: 'IPCA', interestType: 'FIXED_MONTHLY', fixedInterestRate: 1 },
        ],
      }),
    ];
    st.defaultRegimeId = 'r';
    st.fees = [];
    st.fines = [];
    st.paymentMethod = 'ART_354';
    st.parcels = [
      { id: 'd', description: 'débito', category: 'PRINCIPAL', date: '2024-01-10', amount: 1000, regimeId: 'r' },
      { id: 'p', description: 'pagamento', category: 'ABATIMENTO', date: '2024-02-10', amount: 5, regimeId: 'r' },
    ];
    const res = runCalculation(st, db);
    // em 10/02: capital 1000 (sem correção própria na faixa SELIC) e juros = SELIC de jan (1%) = 10
    expect(res.imputation[0].dueCapital).toBeCloseTo(1000, 8);
    expect(res.imputation[0].dueInterest).toBeCloseTo(10, 8);
    // paga 5 de juros; restam 5 de juros (corrigidos por IPCA fev e mar) e capital 1000 com IPCA + 1% em fev e mar
    const corr = 1.02 * 1.005;
    expect(res.condenacaoLiquida).toBeCloseTo(5 * corr + 1000 * corr * (1 + 0.02), 6);
  });
});

describe('identificador do cálculo', async () => {
  const { generateCalcId, normalizeCalcId, calcIdFromText, encryptState, decryptState, cloudPath, contentHash } = await import(
    '../utils/cloudCalc'
  );

  it('gera 16 caracteres e normaliza digitação', () => {
    const id = generateCalcId();
    expect(id).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/);
    expect(normalizeCalcId(id.toLowerCase().replace(/-/g, ' '))).toBe(id);
    expect(normalizeCalcId('7kq2 m9xd 4tpa 3vrh')).toBe('7KQ2-M9XD-4TPA-3VRH');
    expect(normalizeCalcId('OIL0-0000-0000-0000')).toBe('0110-0000-0000-0000');
    expect(normalizeCalcId('curto')).toBeNull();
    expect(calcIdFromText('https://x.github.io/calc/#c=7KQ2-M9XD-4TPA-3VRH')).toBe('7KQ2-M9XD-4TPA-3VRH');
  });

  it('cifra e decifra; identificador errado não abre', async () => {
    const st = createInitialState();
    const env = await encryptState(st.calcId, st);
    expect(env.ct).not.toContain('Cível');
    const back = (await decryptState(st.calcId, env)) as typeof st;
    expect(back.title).toBe(st.title);
    await expect(decryptState(generateCalcId(), env)).rejects.toThrow();
    expect(await cloudPath(st.calcId)).toMatch(/^c\/[0-9a-f]{24}\.json$/);
  });

  it('impressão digital ignora metadados de salvamento', () => {
    const st = createInitialState();
    const h = contentHash(st);
    expect(contentHash({ ...st, cloudSavedAt: 'x', cloudSavedHash: 'y', updatedAt: 'z' })).toBe(h);
    expect(contentHash({ ...st, title: 'outro' })).not.toBe(h);
  });
});

describe('abatimentos – regime com correção', () => {
  it('atualiza o pagamento pelo mesmo regime e deduz do saldo', () => {
    const st = createInitialState();
    st.caseInfo.baseDate = '2024-04-05';
    st.regimes = [regime({ periods: [{ ...blankPeriod('p', 'x'), correctionIndex: 'IPCA', interestType: 'FIXED_MONTHLY', fixedInterestRate: 1 }] })];
    st.defaultRegimeId = 'r';
    st.fees = [];
    st.fines = [];
    st.parcels = [
      { id: 'd', description: 'débito', category: 'PRINCIPAL', date: '2024-01-10', amount: 1000, regimeId: 'r' },
      { id: 'p', description: 'pagamento', category: 'ABATIMENTO', date: '2024-02-10', amount: 300, regimeId: 'r' },
    ];
    const res = runCalculation(st, db);
    const debt = 1000 * 1.01 * 1.02 * 1.005 * 1.03;
    const pay = 300 * 1.02 * 1.005 * 1.02;
    expect(res.abatimentosUpdated).toBeCloseTo(pay, 6);
    expect(res.condenacaoLiquida).toBeCloseTo(debt - pay, 6);
    expect(res.grandTotalExecutado).toBeCloseTo(debt - pay, 6);
  });
});

describe('destaque de honorários contratuais', () => {
  const setup = () => {
    const st = createInitialState();
    st.caseInfo.baseDate = '2024-04-05';
    st.regimes = [regime({ periods: [{ ...blankPeriod('p', 'x'), correctionIndex: 'NONE', interestType: 'NONE' }] })];
    st.defaultRegimeId = 'r';
    st.fees = [];
    st.fines = [{ id: 'm', name: 'Multa', type: 'CUSTOM', enabled: true, rateOrAmount: 100, base: 'VALOR_FIXO' }];
    st.parcels = [
      { id: 'a', description: 'moral', category: 'DANO_MORAL', date: '2024-01-10', amount: 1000, regimeId: 'r' },
      { id: 'b', description: 'material', category: 'DANO_MATERIAL', date: '2024-01-10', amount: 500, regimeId: 'r' },
      { id: 'c', description: 'pagamento', category: 'ABATIMENTO', date: '2024-01-10', amount: 200, regimeId: 'r' },
    ];
    return st;
  };
  const h = (extra = {}) => ({
    id: 'h', enabled: true, holderName: 'Escritório', holderDocument: '', percent: 30,
    scope: 'ALL' as const, parcelIds: [], fineIds: [], ...extra,
  });

  it('por padrão incide sobre todo o crédito do exequente e não altera o total do débito', () => {
    const st = setup();
    st.feeHighlights = [h()];
    const res = runCalculation(st, db);
    expect(res.creditorCredit).toBeCloseTo(1400, 8);
    expect(res.highlightResults[0].amount).toBeCloseTo(420, 8);
    expect(res.creditorNet).toBeCloseTo(980, 8);
    expect(res.grandTotalExecutado).toBeCloseTo(1400, 8);
  });

  it('só sobre as verbas selecionadas (abatimento marcado entra negativo)', () => {
    const st = setup();
    st.feeHighlights = [h({ scope: 'SELECTED', parcelIds: ['a', 'c'], fineIds: [] })];
    const res = runCalculation(st, db);
    expect(res.highlightResults[0].baseAmount).toBeCloseTo(800, 8);
    expect(res.highlightResults[0].amount).toBeCloseTo(240, 8);
  });
});

describe('abertura por identificador gera cópia', () => {
  const saved = {
    ...createInitialState(),
    calcId: 'ABCD-EFGH-JKMN-PQRS',
    title: 'Original',
    cloudSavedAt: '2026-12-01T10:00:00.000Z',
    cloudSavedHash: 'x',
  };

  it('a cópia recebe novo identificador, aponta a origem e fica como não salva', () => {
    const copy = copyFromCloud(JSON.parse(JSON.stringify(saved)), saved.calcId);
    expect(copy.calcId).not.toBe(saved.calcId);
    expect(copy.calcId).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    expect(copy.basedOn).toEqual({ id: saved.calcId, savedAt: saved.cloudSavedAt });
    expect(copy.cloudSavedAt).toBeUndefined();
    expect(copy.cloudSavedHash).toBeUndefined();
    expect(copy.title).toBe('Original');
  });

  it('duplicar um cálculo salvo registra a origem; duplicar um não salvo mantém a origem anterior', () => {
    const dup = duplicateWithNewId(saved);
    expect(dup.basedOn?.id).toBe(saved.calcId);
    const again = duplicateWithNewId(dup);
    expect(again.basedOn?.id).toBe(saved.calcId);
  });

  it('a exportação anônima remove a referência à origem', () => {
    const copy = copyFromCloud(saved, saved.calcId);
    const stripped = stripIdentity(copy, { responsible: true, parties: false, process: false });
    expect(stripped.basedOn).toBeUndefined();
  });
});

describe('ordem modular do demonstrativo e consistência de exportação/auditoria', () => {
  it('mantém a ordem padrão Dados gerais → Critérios → Resumo → Demonstração e normaliza entradas parciais', () => {
    const st = createInitialState();
    expect(st.exportOptions.sectionOrder).toEqual(['GENERAL', 'CRITERIA', 'SUMMARY', 'DEMONSTRATION']);
    expect(normalizeSectionOrder(undefined)).toEqual(DEFAULT_SECTION_ORDER);
    expect(normalizeSectionOrder(['SUMMARY', 'GENERAL', 'SUMMARY', 'INVALIDO'])).toEqual([
      'SUMMARY',
      'GENERAL',
      'CRITERIA',
      'DEMONSTRATION',
    ]);
    const legacy = JSON.parse(JSON.stringify(st));
    delete legacy.exportOptions.sectionOrder;
    expect(normalizeState(legacy).exportOptions.sectionOrder).toEqual(DEFAULT_SECTION_ORDER);

    const custom = JSON.parse(JSON.stringify(st));
    custom.exportOptions.sectionOrder = ['DEMONSTRATION', 'SUMMARY', 'CRITERIA', 'GENERAL'];
    expect(normalizeState(custom).exportOptions.sectionOrder).toEqual([
      'DEMONSTRATION',
      'SUMMARY',
      'CRITERIA',
      'GENERAL',
    ]);
  });

  it('auditoria mês a mês preserva saldo e fator acumulados após transição SELIC → IPCA e SELIC consolidada', () => {
    const reg = regime({
      periods: [
        { ...blankPeriod('a', 'SELIC'), endDate: '2024-02-14', correctionIndex: 'SELIC', interestType: 'SELIC' },
        { ...blankPeriod('b', 'IPCA + 1%'), startDate: '2024-02-15', correctionIndex: 'IPCA', interestType: 'FIXED_MONTHLY', fixedInterestRate: 1 },
      ],
    });
    const r = calculateSingleAmount(1000, '2024-01-10', '2024-04-05', '2024-01-10', reg, makeCalcContext(db, []));
    const last = r.months[r.months.length - 1];
    expect(last.correctedBalance).toBeCloseTo(r.correctedAmount, 8);
    expect(last.correctionFactor).toBeCloseTo(r.correctionFactor, 8);
    // Fator em fev/2024 (pós-SELIC) deve ser maior que o de jan/2024 (SELIC 1%)
    expect(r.months[1].correctedBalance).toBeGreaterThan(r.months[0].correctedBalance);

    const regCons = regime({
      periods: [
        { ...blankPeriod('a', 'antes'), endDate: '2024-02-10', correctionIndex: 'IPCA', interestType: 'FIXED_MONTHLY', fixedInterestRate: 1 },
        { ...blankPeriod('b', 'depois'), startDate: '2024-02-11', correctionIndex: 'SELIC', interestType: 'SELIC', selicBase: 'CONSOLIDATED' },
      ],
    });
    const rCons = calculateSingleAmount(1000, '2024-01-10', '2024-04-05', '2024-01-10', regCons, makeCalcContext(db, []));
    const lastCons = rCons.months[rCons.months.length - 1];
    expect(lastCons.correctedBalance).toBeCloseTo(rCons.correctedAmount, 8);
    expect(lastCons.correctionFactor).toBeCloseTo(rCons.correctionFactor, 8);
  });

  it('notas de imputação do art. 354 não entram em result.notes (teto da SELIC)', () => {
    const st = createInitialState();
    st.caseInfo.baseDate = '2024-04-05';
    st.regimes = [ipcaOnly];
    st.defaultRegimeId = 'r';
    st.paymentMethod = 'ART_354';
    st.parcels = [
      { id: 'd', description: 'débito', category: 'PRINCIPAL', date: '2024-01-10', amount: 1000, regimeId: 'r' },
      { id: 'p', description: 'pagamento', category: 'ABATIMENTO', date: '2024-02-10', amount: 200, regimeId: 'r' },
    ];
    const res = runCalculation(st, db);
    expect(res.notes).toEqual([]);
    expect(res.parcelResults[1].notes.length).toBe(1);
  });

  it('multa fixa / astreintes sem regimeId explícito usa o regime padrão ao atualizar e entra em usedRegimes', () => {
    const st = createInitialState();
    st.caseInfo.baseDate = '2024-04-05';
    st.regimes = [ipcaOnly];
    st.defaultRegimeId = 'r';
    st.parcels = [];
    st.fees = [];
    st.fines = [
      { id: 'ast', name: 'Astreintes', type: 'ASTREINTES', enabled: true, rateOrAmount: 100, days: 5, base: 'VALOR_FIXO', updateFromDate: '2024-01-10' },
    ];
    const res = runCalculation(st, db);
    expect(res.finesResults[0].amount).toBeCloseTo(500 * 1.01 * 1.02 * 1.005, 6);
    expect(usedRegimes(st).map((r) => r.id)).toEqual(['r']);
  });

  it('exportação separa honorários do exequente abaixo do Total Geral do Débito e ignora datas malformadas sem erro', () => {
    const st = createInitialState();
    st.caseInfo.baseDate = '2024-04-05';
    st.regimes = [ipcaOnly];
    st.defaultRegimeId = 'r';
    st.parcels = [{ id: 'd', description: 'débito', category: 'PRINCIPAL', date: '2024-01-10', amount: 1000, regimeId: 'r' }];
    st.fees = [
      {
        id: 'h',
        name: 'Sucumbência recíproca',
        enabled: true,
        mode: 'PERCENTAGE',
        rateOrAmount: 10,
        base: 'CONDENACAO_TOTAL',
        splits: [
          { id: 's1', partyName: 'Executado', role: 'EXECUTADO', sharePercent: 70 },
          { id: 's2', partyName: 'Exequente', role: 'EXEQUENTE', sharePercent: 30 },
        ],
      },
    ];
    const res = runCalculation(st, db);
    const sheets = buildExportRows(st, res, db);
    const totalIdx = sheets.summary.findIndex((r) => r[0] === 'TOTAL GERAL DO DÉBITO');
    const exeqIdx = sheets.summary.findIndex((r) => String(r[0]).includes('a cargo do exequente'));
    expect(totalIdx).toBeGreaterThan(0);
    expect(exeqIdx).toBeGreaterThan(totalIdx);

    // Data malformada não lança exceção
    expect(() => calculateSingleAmount(100, 'invalida', 'outra', '', ipcaOnly, makeCalcContext(db, []))).not.toThrow();
    expect(parsePercent('- 0,32%')).toBe(-0.32);
  });
});

describe('Fazenda Pública e cálculo automático de meses para RRA', () => {
  it('identifica parcelas de 13º salário / gratificação natalina / abono anual sem falsos positivos', () => {
    expect(isThirteenthParcel('13º / Parcela extra (2023)')).toBe(true);
    expect(isThirteenthParcel('13º salário 2022')).toBe(true);
    expect(isThirteenthParcel('13o salário')).toBe(true);
    expect(isThirteenthParcel('Décimo terceiro 2023')).toBe(true);
    expect(isThirteenthParcel('Gratificação natalina 2023')).toBe(true);
    expect(isThirteenthParcel('Abono anual 2022')).toBe(true);
    expect(isThirteenthParcel('Competência 13/2022')).toBe(true);

    // Não deve confundir número sequencial ou dia 13 com 13º salário
    expect(isThirteenthParcel('Parcela 13')).toBe(false);
    expect(isThirteenthParcel('Prestação 13/05/2023')).toBe(false);
    expect(isThirteenthParcel('Diferença salarial 12/2023')).toBe(false);
  });

  it('conta competências mensais distintas + 13º por ano e ignora abatimentos, custas e dano moral', () => {
    const st = createInitialState();
    st.caseInfo.baseDate = '2024-04-05';
    st.regimes = [ipcaOnly];
    st.defaultRegimeId = 'r';
    st.fazendaPublica = {
      enabled: true,
      naturezaVerba: 'REMUNERATORIA',
      alimentar: true,
      recolhimentoIR: true,
      tributacaoRRA: true,
      rraMesesModo: 'AUTO',
      rraApenasAnosAnteriores: false,
      rraMesesManual: 0,
    };
    st.parcels = [
      // Duas rubricas na mesma competência 01/2023 -> contam como 1 mês
      { id: '1', description: 'Vencimento 01/2023', category: 'PRINCIPAL', date: '2023-01-10', amount: 1000, regimeId: 'r' },
      { id: '2', description: 'Gratificação 01/2023', category: 'PRINCIPAL', date: '2023-01-25', amount: 400, regimeId: 'r' },
      // Fevereiro e Dezembro de 2023
      { id: '3', description: 'Vencimento 02/2023', category: 'ALUGUEL_PENSAO', date: '2023-02-10', amount: 1000, regimeId: 'r' },
      { id: '4', description: 'Vencimento 12/2023', category: 'PRINCIPAL', date: '2023-12-10', amount: 1000, regimeId: 'r' },
      // Duas rubricas de 13º em 2023 -> somam apenas +1 competência (2023-13)
      { id: '5', description: '13º / Parcela extra (2023)', category: 'PRINCIPAL', date: '2023-12-20', amount: 1000, regimeId: 'r' },
      { id: '6', description: '13º Gratificação (2023)', category: 'PRINCIPAL', date: '2023-12-20', amount: 400, regimeId: 'r' },
      // Competência no ano da data-base (2024)
      { id: '7', description: 'Vencimento 01/2024', category: 'PRINCIPAL', date: '2024-01-10', amount: 1000, regimeId: 'r' },
      // Verbas que não entram na contagem de meses de RRA
      { id: '8', description: 'Dano moral', category: 'DANO_MORAL', date: '2023-06-10', amount: 5000, regimeId: 'r' },
      { id: '9', description: 'Custas', category: 'CUSTAS_RESSARCIMENTO', date: '2023-07-10', amount: 200, regimeId: 'r' },
      { id: '10', description: 'Pagamento parcial', category: 'ABATIMENTO', date: '2023-08-10', amount: 500, regimeId: 'r' },
    ];

    const res = runCalculation(st, db);
    expect(res.rra.regularMonths).toBe(4); // 01/2023, 02/2023, 12/2023, 01/2024
    expect(res.rra.thirteenthMonths).toBe(1); // 2023-13
    expect(res.rra.autoMonths).toBe(5);
    expect(res.rra.effectiveMonths).toBe(5);
    expect(res.rra.currentYearMonths).toBe(1); // 01/2024
    expect(res.rra.firstMonth).toBe('2023-01');
    expect(res.rra.lastMonth).toBe('2024-01');
    expect(formatRraMonths(res.rra.effectiveMonths)).toBe('5 meses');
    expect(formatRraMonths(1)).toBe('1 mês');

    // Filtrando apenas anos-calendário anteriores ao ano da data-base (2024)
    const rraPrior = computeRraMonths(
      st.parcels,
      { ...st.fazendaPublica, rraApenasAnosAnteriores: true },
      st.caseInfo.baseDate
    );
    expect(rraPrior.autoMonths).toBe(4);
    expect(rraPrior.effectiveMonths).toBe(4);
    expect(rraPrior.lastMonth).toBe('2023-12');

    // Modo manual
    const rraManual = computeRraMonths(
      st.parcels,
      { ...st.fazendaPublica, rraMesesModo: 'MANUAL', rraMesesManual: 36 },
      st.caseInfo.baseDate
    );
    expect(rraManual.autoMonths).toBe(5);
    expect(rraManual.effectiveMonths).toBe(36);
  });

  it('normaliza estado legado sem fazendaPublica e exporta dados fiscais / RRA quando ativados', () => {
    const legacy = JSON.parse(JSON.stringify(createInitialState()));
    delete legacy.fazendaPublica;
    const norm = normalizeState(legacy);
    expect(norm.fazendaPublica.enabled).toBe(false);
    expect(norm.exportOptions.showFazendaPublica).toBe(true);

    // Se recolhimentoIR = false, tributacaoRRA é forçado a false na normalização
    const inconsistent = JSON.parse(JSON.stringify(norm));
    inconsistent.fazendaPublica = {
      enabled: true,
      naturezaVerba: 'INDENIZATORIA',
      alimentar: false,
      recolhimentoIR: false,
      tributacaoRRA: true,
      rraMesesModo: 'AUTO',
      rraMesesManual: 0,
    };
    const fixed = normalizeState(inconsistent);
    expect(fixed.fazendaPublica.tributacaoRRA).toBe(false);

    // Exportação com Fazenda Pública + RRA ativados
    const st = createInitialState();
    st.caseInfo.baseDate = '2024-04-05';
    st.regimes = [ipcaOnly];
    st.defaultRegimeId = 'r';
    st.parcels = [
      { id: '1', description: 'Parcela 01/2023', category: 'PRINCIPAL', date: '2023-01-10', amount: 1000, regimeId: 'r' },
      { id: '2', description: 'Parcela 02/2023', category: 'PRINCIPAL', date: '2023-02-10', amount: 1000, regimeId: 'r' },
    ];
    st.fazendaPublica = {
      enabled: true,
      naturezaVerba: 'REMUNERATORIA',
      alimentar: true,
      recolhimentoIR: true,
      tributacaoRRA: true,
      rraMesesModo: 'AUTO',
      rraMesesManual: 0,
    };
    const res = runCalculation(st, db);
    const sheets = buildExportRows(st, res, db);
    expect(sheets.header).toContainEqual(['Natureza da verba', 'Remuneratória']);
    expect(sheets.header).toContainEqual(['Natureza alimentar', 'Sim']);
    expect(sheets.header).toContainEqual(['Recolhimento de IR', 'Sim']);
    expect(sheets.header.some((r) => r[0] === 'Quantidade de meses (RRA)' && String(r[1]).startsWith('2 meses'))).toBe(
      true
    );

    // Desativado em exportOptions -> não sai na exportação
    st.exportOptions.showFazendaPublica = false;
    const hiddenSheets = buildExportRows(st, res, db);
    expect(hiddenSheets.header.some((r) => r[0] === 'Natureza da verba')).toBe(false);
  });
});


