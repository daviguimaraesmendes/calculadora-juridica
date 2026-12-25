import type {
  AttorneyFee,
  CalculationResult,
  CalculationState,
  CaseInfo,
  FazendaPublicaInfo,
  FeeResult,
  FeeHighlightResult,
  FineResult,
  ImputationRow,
  IndicesDatabase,
  InterestStartMode,
  MonthDetail,
  Parcel,
  ParcelResult,
  RegimePeriod,
  RraResult,
  UpdateRegime,
} from '../types/calculator';
import { currencyAt, divisorToReal, REAL_START } from './currency';
import { imputePayments } from './imputation';
import { getSeriesRate, makeSeriesContext, seriesLabel, type SeriesContext } from './series';

/** Contexto compartilhado de um cálculo: séries + registro de lacunas de índice. */
export interface CalcContext extends SeriesContext {
  missing: Map<string, Set<string>>;
}

export function makeCalcContext(
  db: IndicesDatabase | null,
  customSeries: CalculationState['customSeries'] | undefined
): CalcContext {
  return { ...makeSeriesContext(db, customSeries), missing: new Map() };
}

function parseYMD(dateStr: string): { y: number; m: number; d: number } | null {
  if (!dateStr) return null;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  return { y: parts[0], m: parts[1], d: parts[2] };
}

function toYM(y: number, m: number): string {
  return `${y}-${String(m).padStart(2, '0')}`;
}

function daysInMonth(y: number, m: number): number {
  return new Date(y, m, 0).getDate();
}

interface MonthSlot {
  y: number;
  m: number;
  ym: string;
  dim: number;
  /** Dias já decorridos no mês antes do início do intervalo (0 = desde o 1º dia) */
  fromDay: number;
  /** Último dia do intervalo dentro do mês (dim = até o fim do mês) */
  toDay: number;
  isFirst: boolean;
  isLast: boolean;
}

/**
 * Enumera as competências entre duas datas. A contagem pro rata segue o critério
 * (data final − data inicial) em dias: o dia inicial não conta, o dia final conta.
 */
export function enumerateMonths(startDate: string, endDate: string): MonthSlot[] {
  const s = parseYMD(startDate);
  const e = parseYMD(endDate);
  if (!s || !e || startDate > endDate) return [];
  const out: MonthSlot[] = [];
  let cy = s.y;
  let cm = s.m;
  while (cy < e.y || (cy === e.y && cm <= e.m)) {
    const dim = daysInMonth(cy, cm);
    const isFirst = cy === s.y && cm === s.m;
    const isLast = cy === e.y && cm === e.m;
    out.push({
      y: cy,
      m: cm,
      ym: toYM(cy, cm),
      dim,
      fromDay: isFirst ? Math.min(s.d, dim) : 0,
      toDay: isLast ? Math.min(e.d, dim) : dim,
      isFirst,
      isLast,
    });
    cm += 1;
    if (cm > 12) {
      cm = 1;
      cy += 1;
    }
  }
  return out;
}

/**
 * Faixa aplicável à competência. Critério do dia 15: a competência pertence à faixa cuja
 * vigência cobre a maior parte do mês (início até o dia 15, fim a partir do dia 15).
 */
export function findMatchingPeriod(periods: RegimePeriod[], ym: string): RegimePeriod | null {
  for (const p of periods) {
    const sYm = p.startDate ? p.startDate.slice(0, 7) : '0000-00';
    const eYm = p.endDate ? p.endDate.slice(0, 7) : '9999-99';
    const afterStart =
      !p.startDate || ym > sYm || (ym === sYm && Number(p.startDate.slice(8, 10)) <= 15);
    const beforeEnd =
      !p.endDate || ym < eYm || (ym === eYm && Number(p.endDate.slice(8, 10)) >= 15);
    if (afterStart && beforeEnd) return p;
  }
  // Faixas mal encadeadas (lacuna inferior a um mês): critério simples de ano-mês
  for (const p of periods) {
    const sYm = p.startDate ? p.startDate.slice(0, 7) : '0000-00';
    const eYm = p.endDate ? p.endDate.slice(0, 7) : '9999-99';
    if (ym >= sYm && ym <= eYm) return p;
  }
  return null;
}

export function resolveInterestStartDate(
  parcel: Parcel,
  regime: UpdateRegime,
  caseInfo: CaseInfo
): string {
  const mode: InterestStartMode =
    (parcel.interestStartOverride as InterestStartMode) || regime.defaultInterestStart || 'PARCEL_DATE';
  switch (mode) {
    case 'CITACAO':
      return caseInfo.citationDate || parcel.date;
    case 'AJUIZAMENTO':
      return caseInfo.filingDate || parcel.date;
    case 'TRANSITO':
      return caseInfo.finalityDate || parcel.date;
    case 'CUSTOM':
      return parcel.customInterestDate || regime.customInterestDate || parcel.date;
    case 'PARCEL_DATE':
    default:
      return parcel.date;
  }
}

const MARCO_SEM_DATA: Partial<Record<InterestStartMode, [campo: keyof CaseInfo, nome: string]>> = {
  CITACAO: ['citationDate', 'da citação'],
  AJUIZAMENTO: ['filingDate', 'do ajuizamento'],
  TRANSITO: ['finalityDate', 'do trânsito em julgado'],
};

/**
 * Parcelas cujos juros dependem de um marco do processo que não foi informado. Sem a data,
 * resolveInterestStartDate conta os juros desde a própria parcela, o que pode aumentar o débito.
 */
export function missingInterestStartWarnings(
  state: Pick<CalculationState, 'caseInfo' | 'regimes' | 'defaultRegimeId' | 'parcels'>
): string[] {
  const { caseInfo, regimes, defaultRegimeId, parcels } = state;
  const fallback = regimes.find((r) => r.id === defaultRegimeId) || regimes[0];
  const counts = new Map<InterestStartMode, number>();
  for (const parcel of parcels) {
    const regime = regimes.find((r) => r.id === parcel.regimeId) || fallback;
    if (!regime || !regime.periods.some((p) => p.interestType !== 'NONE' || p.compensatoryRateMonthly > 0)) continue;
    const mode = (parcel.interestStartOverride as InterestStartMode) || regime.defaultInterestStart;
    const marco = MARCO_SEM_DATA[mode];
    if (marco && !caseInfo[marco[0]]) counts.set(mode, (counts.get(mode) || 0) + 1);
  }
  return Array.from(counts, ([mode, n]) => {
    const nome = MARCO_SEM_DATA[mode]![1];
    return `Falta a data ${nome} (aba 1), usada como início dos juros em ${n} parcela(s). Sem ela, os juros são contados desde a data de cada parcela.`;
  });
}

function isSelicPeriod(p: RegimePeriod): boolean {
  return p.correctionIndex === 'SELIC' || p.interestType === 'SELIC';
}

function noteMissing(ctx: CalcContext, key: string, ym: string) {
  if (!ctx.missing.has(key)) ctx.missing.set(key, new Set());
  ctx.missing.get(key)!.add(ym);
}

/** Taxa mensal (%) de correção monetária de uma faixa na competência. */
function correctionRateFor(
  key: string,
  period: RegimePeriod,
  ym: string,
  ctx: CalcContext
): { rate: number; missing: boolean } {
  if (!key || key === 'NONE') return { rate: 0, missing: false };
  if (key === 'FIXED') {
    const r = period.fixedCorrectionRate || 0;
    const monthly =
      period.fixedCorrectionUnit === 'ANNUAL' ? (Math.pow(1 + r / 100, 1 / 12) - 1) * 100 : r;
    return { rate: monthly, missing: false };
  }
  const res = getSeriesRate(key, ym, ctx);
  if (res.missing) noteMissing(ctx, key, ym);
  return res;
}

/** Taxa mensal (%) de juros de uma faixa na competência (antes da proporcionalização). */
function interestRateFor(
  period: RegimePeriod,
  ym: string,
  ctx: CalcContext
): { rate: number; missing: boolean } {
  const t = period.interestType;
  if (!t || t === 'NONE') return { rate: 0, missing: false };
  if (t === 'FIXED_MONTHLY') return { rate: period.fixedInterestRate || 0, missing: false };
  if (t === 'FIXED_ANNUAL') {
    const annual = period.fixedInterestRate || 0;
    // Juros simples: 12% a.a. = 1% a.m.; compostos: taxa mensal equivalente
    const monthly =
      period.interestCapitalization === 'COMPOUND'
        ? (Math.pow(1 + annual / 100, 1 / 12) - 1) * 100
        : annual / 12;
    return { rate: monthly, missing: false };
  }
  const res = getSeriesRate(t, ym, ctx);
  if (res.missing) noteMissing(ctx, t, ym);
  const pct = period.interestPercentOfSeries ?? 100;
  // Taxa de juros negativa é tratada como zero (art. 406, § 3º, CC, na redação da Lei 14.905/2024)
  return { rate: Math.max(0, res.rate) * (pct / 100), missing: res.missing };
}

export interface SingleAmountResult {
  correctionFactor: number;
  /** Valor corrigido só pelos índices de correção (sem a SELIC englobada e sem juros) */
  baseCorrected: number;
  correctedAmount: number;
  interestAmount: number;
  compensatoryAmount: number;
  totalInterestRatePercent: number;
  subtotal: number;
  months: MonthDetail[];
  warnings: string[];
  /** Notas de auditoria (ex.: comparação com o teto da SELIC) */
  notes: string[];
  /** Fatores acumulados, para decompor o saldo em capital, juros e SELIC (imputação do art. 354 do CC) */
  parts: AccrualParts;
}

/** Fatores decimais acumulados entre as duas datas, sobre o capital corrigido. */
export interface AccrualParts {
  /** Fator de correção monetária (sem a SELIC englobada) */
  correction: number;
  /** Juros simples anteriores ao início da SELIC (ou todos, se a SELIC não incidiu) */
  simpleBeforeSelic: number;
  /** Juros simples posteriores ao início da SELIC */
  simpleAfterSelic: number;
  /** Fator dos juros compostos (1 = sem juros compostos) */
  compoundFactor: number;
  /** O mesmo fator no início da SELIC */
  compoundAtSelicStart: number;
  compensatory: number;
  selicSimple: number;
  /** Fator da SELIC composta (1 = sem SELIC composta) */
  selicCompoundFactor: number;
  selicStarted: boolean;
  /** Base da SELIC sobre o capital corrigido: 1 ou 1 + juros anteriores (valor consolidado) */
  selicBase: number;
  selicConsolidated: boolean;
  /** SELIC aplicada como teto, sobre o capital corrigido (já multiplicada pela sua base) */
  capSelic: number;
  /** A parte dela que também incide sobre juros simples anteriores à etapa (base consolidada) */
  capSelicOnInterest: number;
  /** O mesmo para os juros compostos anteriores à etapa */
  capSelicOnCompound: number;
}

const NEUTRAL_PARTS: AccrualParts = {
  correction: 1,
  simpleBeforeSelic: 0,
  simpleAfterSelic: 0,
  compoundFactor: 1,
  compoundAtSelicStart: 1,
  compensatory: 0,
  selicSimple: 0,
  selicCompoundFactor: 1,
  selicStarted: false,
  selicBase: 1,
  selicConsolidated: false,
  capSelic: 0,
  capSelicOnInterest: 0,
  capSelicOnCompound: 0,
};

/** Termo inicial que nunca chega: só correção monetária, sem juros em nenhuma competência */
export const NO_INTEREST = '9999-12-31';

/** Acumulador de uma faixa com teto pela SELIC (EC 136/2025). */
interface CapTracker {
  periodId: string;
  label: string;
  base: RegimePeriod['capSelicBase'];
  /** Fator de correção anterior à faixa (para reconstruir a auditoria) */
  factorBefore: number;
  selicBefore: number;
  /** Fator de correção aplicado na parcela da faixa sujeita a juros */
  corrIntFactor: number;
  simple: number;
  compound: number;
  selicSum: number;
  months: { idx: number; preFactor: number; selicRate: number }[];
  firstYm: string;
  lastYm: string;
}

const CAP_BASE_LABEL = {
  PRINCIPAL: ' só sobre o principal corrigido',
  CONSOLIDATED: ' sobre o principal corrigido e os juros anteriores',
};

function fmtPct(v: number): string {
  return `${v.toLocaleString('pt-BR', { minimumFractionDigits: 4, maximumFractionDigits: 4 })}%`;
}

function fmtYm(ym: string): string {
  const [y, m] = ym.split('-');
  return `${m}/${y}`;
}

export function calculateSingleAmount(
  amount: number,
  startDate: string,
  endDate: string,
  interestStartDate: string,
  regime: UpdateRegime | undefined,
  ctx: CalcContext,
  /** Substitui a regra do regime para o mês inicial e o final (cálculo em etapas) */
  monthRule?: { includeStart?: boolean; includeEnd?: boolean }
): SingleAmountResult {
  const identity: SingleAmountResult = {
    correctionFactor: 1,
    baseCorrected: amount,
    correctedAmount: amount,
    interestAmount: 0,
    compensatoryAmount: 0,
    totalInterestRatePercent: 0,
    subtotal: amount,
    months: [],
    warnings: [],
    notes: [],
    parts: NEUTRAL_PARTS,
  };
  if (
    !regime ||
    !startDate ||
    !endDate ||
    !parseYMD(startDate) ||
    !parseYMD(endDate) ||
    startDate >= endDate ||
    amount === 0
  ) {
    if (!regime && amount !== 0) identity.warnings.push('Regime de atualização inexistente.');
    return identity;
  }

  const slots = enumerateMonths(startDate, endDate);
  const warnings: string[] = [];
  const details: MonthDetail[] = [];
  const proRata = regime.proRataMode === 'PRO_RATA_DIE';
  const includeStart = monthRule?.includeStart ?? regime.includeStartMonth ?? true;
  const includeEnd = monthRule?.includeEnd ?? regime.includeEndMonth ?? false;

  const is = parseYMD(interestStartDate || startDate) || parseYMD(startDate)!;
  const interestStartYm = toYM(is.y, is.m);

  let correctionFactor = 1;
  let simpleInterest = 0; // decimal acumulado (juros simples)
  let compoundInterestFactor = 1;
  let compensatorySum = 0;
  let selicSimple = 0;
  let selicCompound = 1;
  let interestBeforeSelic: number | null = null;
  let simpleAtSelicStart = 0;
  let compoundAtSelicStart = 1;
  let consolidatedSelic = false;
  let gapMonths = 0;
  let missingMonths = 0;
  let capSelic = 0;
  let capSelicOnInterest = 0;
  let capSelicOnCompound = 0;
  const notes: string[] = [];
  let cap: CapTracker | null = null;

  const effectiveCorrected = (baseFactor: number, selicAcc: number, capAcc = capSelic) => {
    const base = amount * baseFactor;
    const sBase =
      consolidatedSelic && interestBeforeSelic !== null ? base * (1 + interestBeforeSelic) : base;
    const corr = base + sBase * selicAcc + base * capAcc;
    return { corr, factor: amount !== 0 ? corr / amount : 1 };
  };

  /**
   * Fecha a faixa com teto: se correção + juros acumulados na faixa superarem a SELIC
   * acumulada no mesmo intervalo, substitui-os pela SELIC (simples) e refaz a auditoria.
   */
  const closeCap = () => {
    if (!cap) return;
    const c = cap;
    cap = null;
    if (c.months.length === 0) return;
    const pct = (c.corrIntFactor - 1 + c.simple + (c.compound - 1)) * 100;
    const selicPct = c.selicSum * 100;
    const range = c.firstYm === c.lastYm ? fmtYm(c.firstYm) : `${fmtYm(c.firstYm)} a ${fmtYm(c.lastYm)}`;
    if (pct > selicPct + 1e-12) {
      correctionFactor /= c.corrIntFactor;
      simpleInterest -= c.simple;
      compoundInterestFactor /= c.compound;
      const capBefore = capSelic;
      // Juros anteriores à faixa integram a base consolidada; a SELIC já vencida, nunca
      const capBase = c.base === 'CONSOLIDATED' ? simpleInterest + compoundInterestFactor : 1;
      if (c.base) {
        capSelic += c.selicSum * capBase;
        if (c.base === 'CONSOLIDATED') {
          capSelicOnInterest += c.selicSum;
          capSelicOnCompound += c.selicSum * compoundInterestFactor;
        }
      } else {
        // Cálculo salvo antes da escolha da base: segue a base da faixa anterior
        if (interestBeforeSelic === null) {
          interestBeforeSelic = simpleInterest + (compoundInterestFactor - 1);
          simpleAtSelicStart = simpleInterest;
          compoundAtSelicStart = compoundInterestFactor;
        }
        selicSimple += c.selicSum;
      }
      let cf = c.factorBefore;
      let acc = 0;
      for (const m of c.months) {
        cf *= m.preFactor;
        acc += m.selicRate / 100;
        const d = details[m.idx];
        const eff = c.base
          ? effectiveCorrected(cf, c.selicBefore, capBefore + acc * capBase)
          : effectiveCorrected(cf, c.selicBefore + acc);
        details[m.idx] = {
          ...d,
          periodLabel: `${d.periodLabel} → SELIC (teto)`,
          correctionIndex: m.selicRate > 0 ? 'SELIC' : d.correctionIndex,
          correctionRate: (m.preFactor - 1) * 100 + m.selicRate,
          correctionFactor: eff.factor,
          interestType: m.selicRate > 0 ? 'SELIC' : 'NONE',
          interestRate: 0,
          correctedBalance: eff.corr,
          interestAccruedMonth: 0,
        };
      }
      notes.push(
        `${c.label} (${range}): correção + juros somaram ${fmtPct(pct)}, acima da SELIC do período (${fmtPct(selicPct)}); aplicada a SELIC${c.base ? CAP_BASE_LABEL[c.base] : ''}.`
      );
    } else {
      notes.push(
        `${c.label} (${range}): correção + juros somaram ${fmtPct(pct)}, dentro do teto da SELIC do período (${fmtPct(selicPct)}); mantidos os critérios da faixa.`
      );
    }
  };

  for (const slot of slots) {
    // Peso da competência (fração do mês efetivamente decorrida)
    let weight: number;
    if (proRata) {
      weight = Math.max(0, slot.toDay - slot.fromDay) / slot.dim;
    } else if (slot.isFirst && slot.isLast) {
      weight = includeStart && includeEnd ? 1 : 0;
    } else if (slot.isFirst) {
      weight = includeStart ? 1 : 0;
    } else if (slot.isLast) {
      weight = includeEnd ? 1 : 0;
    } else {
      weight = 1;
    }
    if (weight <= 0) continue;

    // Fração do peso já sob incidência de juros
    let interestWeight: number;
    if (slot.ym < interestStartYm) {
      interestWeight = 0;
    } else if (slot.ym > interestStartYm || !proRata) {
      interestWeight = weight;
    } else {
      const from = Math.max(slot.fromDay, Math.min(is.d, slot.dim));
      interestWeight = Math.max(0, slot.toDay - from) / slot.dim;
    }

    const period = findMatchingPeriod(regime.periods, slot.ym);
    if (cap && (!period || period.id !== cap.periodId)) closeCap();
    if (!period) {
      gapMonths += 1;
      continue;
    }

    let missingWarn = false;
    const capped = !!period.capBySelic && !isSelicPeriod(period);
    if (capped && !cap) {
      cap = {
        periodId: period.id,
        label: period.label || 'Faixa com teto pela SELIC',
        base: period.capSelicBase,
        factorBefore: correctionFactor,
        selicBefore: selicSimple + (selicCompound - 1),
        corrIntFactor: 1,
        simple: 0,
        compound: 1,
        selicSum: 0,
        months: [],
        firstYm: slot.ym,
        lastYm: slot.ym,
      };
    }

    if (isSelicPeriod(period)) {
      const pre = period.preInterestCorrection || '';
      const selicWeight = pre ? interestWeight : weight;
      const preWeight = pre ? weight - interestWeight : 0;
      let preRate = 0;
      if (preWeight > 0) {
        const r = correctionRateFor(pre, period, slot.ym, ctx);
        if (r.missing) missingWarn = true;
        preRate = r.rate;
        correctionFactor *= Math.pow(1 + preRate / 100, preWeight);
      }
      let selicRate = 0;
      if (selicWeight > 0) {
        if (interestBeforeSelic === null) {
          interestBeforeSelic = simpleInterest + (compoundInterestFactor - 1);
          simpleAtSelicStart = simpleInterest;
          compoundAtSelicStart = compoundInterestFactor;
          consolidatedSelic = period.selicBase === 'CONSOLIDATED';
        }
        const r = getSeriesRate('SELIC', slot.ym, ctx);
        if (r.missing) {
          noteMissing(ctx, 'SELIC', slot.ym);
          missingWarn = true;
        }
        if (period.selicAccumulation === 'COMPOUND') {
          selicCompound *= Math.pow(1 + r.rate / 100, selicWeight);
          selicRate = (Math.pow(1 + r.rate / 100, selicWeight) - 1) * 100;
        } else {
          selicRate = r.rate * selicWeight;
          selicSimple += selicRate / 100;
        }
      }
      if (missingWarn) missingMonths += 1;
      const selicAcc = selicSimple + (selicCompound - 1);
      const eff = effectiveCorrected(correctionFactor, selicAcc);
      details.push({
        month: slot.ym,
        periodLabel: period.label || 'SELIC',
        correctionIndex: preWeight > 0 && selicWeight === 0 ? pre : 'SELIC',
        correctionRate: preWeight > 0 ? preRate * preWeight + selicRate : selicRate,
        correctionFactor: eff.factor,
        interestType: 'SELIC',
        interestRate: 0,
        compensatoryRate: 0,
        correctedBalance: eff.corr,
        interestAccruedMonth: 0,
        weight,
        missingIndexWarning: missingWarn,
      });
      continue;
    }

    // 1) Correção monetária (capitalizada; pro rata exponencial)
    let corrRate = 0;
    let corrEff = 0;
    if (period.correctionIndex && period.correctionIndex !== 'NONE') {
      const r = correctionRateFor(period.correctionIndex, period, slot.ym, ctx);
      if (r.missing) missingWarn = true;
      let eff = r.rate;
      if (period.ignoreDeflation && eff < 0) eff = 0;
      corrEff = eff;
      const monthFactor = Math.pow(1 + eff / 100, weight);
      corrRate = (monthFactor - 1) * 100;
      correctionFactor *= monthFactor;
      if (cap) {
        // A comparação com a SELIC alcança só a fração do mês já sob juros
        cap.corrIntFactor *= Math.pow(1 + eff / 100, interestWeight);
      }
    }

    // 2) Juros moratórios (só a partir do termo inicial)
    let intRate = 0;
    if (interestWeight > 0 && period.interestType !== 'NONE') {
      const r = interestRateFor(period, slot.ym, ctx);
      if (r.missing) missingWarn = true;
      if (period.interestCapitalization === 'COMPOUND') {
        const f = Math.pow(1 + r.rate / 100, interestWeight);
        compoundInterestFactor *= f;
        intRate = (f - 1) * 100;
        if (cap) cap.compound *= f;
      } else {
        intRate = r.rate * interestWeight;
        simpleInterest += intRate / 100;
        if (cap) cap.simple += intRate / 100;
      }
    }

    if (cap) {
      let selicRate = 0;
      if (interestWeight > 0) {
        const r = getSeriesRate('SELIC', slot.ym, ctx);
        if (r.missing) {
          noteMissing(ctx, 'SELIC', slot.ym);
          missingWarn = true;
        }
        selicRate = r.rate * interestWeight;
        cap.selicSum += selicRate / 100;
      }
      cap.months.push({
        idx: details.length,
        preFactor: Math.pow(1 + corrEff / 100, weight - interestWeight),
        selicRate,
      });
      cap.lastYm = slot.ym;
    }

    // 3) Juros compensatórios (simples)
    let compRate = 0;
    if (interestWeight > 0 && period.compensatoryRateMonthly > 0) {
      compRate = period.compensatoryRateMonthly * interestWeight;
      compensatorySum += compRate / 100;
    }

    if (missingWarn) missingMonths += 1;
    const curBaseCorrected = amount * correctionFactor;
    const eff = effectiveCorrected(correctionFactor, selicSimple + (selicCompound - 1));
    details.push({
      month: slot.ym,
      periodLabel: period.label || seriesLabel(period.correctionIndex, ctx),
      correctionIndex: period.correctionIndex,
      correctionRate: corrRate,
      correctionFactor: eff.factor,
      interestType: interestWeight > 0 ? period.interestType : 'NONE',
      interestRate: intRate,
      compensatoryRate: compRate,
      correctedBalance: eff.corr,
      interestAccruedMonth: curBaseCorrected * ((intRate + compRate) / 100),
      weight,
      missingIndexWarning: missingWarn,
    });
  }

  closeCap();

  const baseCorrected = amount * correctionFactor;
  const totalInterestDecimal = simpleInterest + (compoundInterestFactor - 1);
  const selicDecimal = selicSimple + (selicCompound - 1);
  const selicBase =
    consolidatedSelic && interestBeforeSelic !== null
      ? baseCorrected * (1 + interestBeforeSelic)
      : baseCorrected;
  const correctedAmount = baseCorrected + selicBase * selicDecimal + baseCorrected * capSelic;
  const interestAmount = baseCorrected * totalInterestDecimal;
  const compensatoryAmount = baseCorrected * compensatorySum;
  const subtotal = correctedAmount + interestAmount + compensatoryAmount;

  if (missingMonths > 0) {
    warnings.push(`${missingMonths} competência(s) sem índice publicado (considerado 0%).`);
  }
  if (gapMonths > 0) {
    warnings.push(
      `${gapMonths} competência(s) sem faixa de regime correspondente (não atualizadas). Revise as datas das faixas.`
    );
  }

  return {
    correctionFactor: amount !== 0 ? correctedAmount / amount : 1,
    baseCorrected,
    correctedAmount,
    interestAmount,
    compensatoryAmount,
    totalInterestRatePercent: (totalInterestDecimal + compensatorySum) * 100,
    subtotal,
    months: details,
    warnings,
    notes,
    parts: {
      correction: correctionFactor,
      simpleBeforeSelic: interestBeforeSelic === null ? simpleInterest : simpleAtSelicStart,
      simpleAfterSelic: interestBeforeSelic === null ? 0 : simpleInterest - simpleAtSelicStart,
      compoundFactor: compoundInterestFactor,
      compoundAtSelicStart: interestBeforeSelic === null ? compoundInterestFactor : compoundAtSelicStart,
      compensatory: compensatorySum,
      selicSimple,
      selicCompoundFactor: selicCompound,
      selicStarted: interestBeforeSelic !== null,
      selicBase: consolidatedSelic && interestBeforeSelic !== null ? 1 + interestBeforeSelic : 1,
      selicConsolidated: consolidatedSelic,
      capSelic,
      capSelicOnInterest,
      capSelicOnCompound,
    },
  };
}

export function runCalculation(
  state: CalculationState,
  db: IndicesDatabase | null
): CalculationResult {
  const { caseInfo, regimes, defaultRegimeId, parcels, fines, fees } = state;
  const baseDate = caseInfo.baseDate;
  const globalWarnings: string[] = [];
  const ctx = makeCalcContext(db, state.customSeries);
  const convertCurrency = state.convertHistoricalCurrency !== false;

  const regimeMap = new Map<string, UpdateRegime>();
  for (const r of regimes) regimeMap.set(r.id, r);
  const fallbackRegime = regimeMap.get(defaultRegimeId) || regimes[0];

  if (!baseDate) globalWarnings.push('Data-base da atualização não informada.');
  globalWarnings.push(...missingInterestStartWarnings(state));

  const parcelResults: ParcelResult[] = parcels.map((parcel) => {
    const regime = regimeMap.get(parcel.regimeId) || fallbackRegime;
    const effInterestStart = regime ? resolveInterestStartDate(parcel, regime, caseInfo) : parcel.date;
    const nominal = Math.abs(parcel.amount || 0);
    const isOldCurrency = convertCurrency && !!parcel.date && parcel.date < REAL_START;
    const divisor = isOldCurrency ? divisorToReal(parcel.date) : 1;
    const amountInReais = nominal / divisor;
    const calc = calculateSingleAmount(amountInReais, parcel.date, baseDate, effInterestStart, regime, ctx);
    const warnings = [...calc.warnings];
    if (parcel.regimeId && !regimeMap.has(parcel.regimeId)) {
      warnings.unshift('Regime atribuído não existe mais; usado o regime padrão.');
    }
    const isAbatimento = parcel.category === 'ABATIMENTO';

    return {
      parcel,
      regimeName: regime?.name || 'Sem regime',
      effectiveInterestStart: effInterestStart,
      originalAmount: nominal,
      originalCurrency: isOldCurrency ? currencyAt(parcel.date).symbol : 'R$',
      amountInReais,
      correctionFactor: calc.correctionFactor,
      correctedAmount: calc.correctedAmount,
      correctionDelta: calc.correctedAmount - amountInReais,
      totalInterestRatePercent: calc.totalInterestRatePercent,
      interestAmount: calc.interestAmount,
      compensatoryAmount: calc.compensatoryAmount,
      subtotal: calc.subtotal,
      signedSubtotal: isAbatimento ? -calc.subtotal : calc.subtotal,
      months: calc.months,
      warnings,
      notes: calc.notes,
    };
  });

  let principalOriginal = 0;
  let principalCorrected = 0;
  let principalInterest = 0;
  let principalTotal = 0;
  let custasOriginal = 0;
  let custasCorrected = 0;
  let custasInterest = 0;
  let custasTotal = 0;
  let abatimentosOriginal = 0;
  let abatimentosUpdated = 0;

  for (const pr of parcelResults) {
    if (pr.parcel.category === 'ABATIMENTO') {
      abatimentosOriginal += pr.amountInReais;
      abatimentosUpdated += pr.subtotal;
    } else if (pr.parcel.category === 'CUSTAS_RESSARCIMENTO') {
      custasOriginal += pr.amountInReais;
      custasCorrected += pr.correctedAmount;
      custasInterest += pr.interestAmount + pr.compensatoryAmount;
      custasTotal += pr.subtotal;
    } else {
      principalOriginal += pr.amountInReais;
      principalCorrected += pr.correctedAmount;
      principalInterest += pr.interestAmount + pr.compensatoryAmount;
      principalTotal += pr.subtotal;
    }
    const structural = pr.warnings.filter((w) => !w.includes('sem índice publicado'));
    for (const w of structural) {
      if (globalWarnings.length < 12) globalWarnings.push(`${pr.parcel.description || 'Parcela'}: ${w}`);
    }
    if (!pr.parcel.date) {
      globalWarnings.push(`${pr.parcel.description || 'Parcela'}: sem data (não atualizada).`);
    } else if (baseDate && pr.parcel.date > baseDate) {
      globalWarnings.push(
        `${pr.parcel.description || 'Parcela'}: data posterior à data-base (não atualizada).`
      );
    }
  }

  // Imputação na data do pagamento (arts. 354 e 355 do CC): o efeito dos pagamentos na data-base
  // substitui a soma dos pagamentos atualizados em paralelo
  const paymentMethod = state.paymentMethod === 'ART_354' ? 'ART_354' : 'PARALLEL';
  let imputation: ImputationRow[] = [];
  const payments = parcelResults.filter((pr) => pr.parcel.category === 'ABATIMENTO');
  if (paymentMethod === 'ART_354' && payments.length > 0 && baseDate) {
    const debts = parcelResults.filter((pr) => pr.parcel.category !== 'ABATIMENTO');
    const imp = imputePayments({
      debts,
      payments,
      baseDate,
      regimeOf: (pr) => regimeMap.get(pr.parcel.regimeId) || fallbackRegime,
      ctx,
    });
    imputation = imp.rows;
    abatimentosUpdated = principalTotal + custasTotal - imp.netDebt + imp.credit;
    // Na tabela, cada pagamento mostra seu efeito na data-base, e não a atualização em paralelo
    for (const pr of payments) {
      const effect = imp.effectById.get(pr.parcel.id);
      const row = imp.rows.find((r) => r.paymentId === pr.parcel.id);
      if (effect === undefined || !row) {
        // Sem data ou posterior à data-base: fora da imputação, não reduz o débito nesta data-base
        pr.correctedAmount = 0;
        pr.correctionFactor = 0;
        pr.correctionDelta = 0;
        pr.interestAmount = 0;
        pr.compensatoryAmount = 0;
        pr.totalInterestRatePercent = 0;
        pr.subtotal = 0;
        pr.signedSubtotal = 0;
        pr.months = [];
        if (pr.amountInReais > 0) {
          const why = pr.parcel.date ? 'pagamento posterior à data-base' : 'pagamento sem data';
          pr.notes = [`Não imputado: ${why}.`];
          globalWarnings.push(`${pr.parcel.description || 'Pagamento'}: ${why}, não imputado (art. 354 do CC).`);
        }
        continue;
      }
      pr.correctedAmount = effect;
      pr.interestAmount = 0;
      pr.compensatoryAmount = 0;
      pr.totalInterestRatePercent = 0;
      pr.subtotal = effect;
      pr.signedSubtotal = -effect;
      pr.correctionFactor = pr.amountInReais > 0 ? effect / pr.amountInReais : 1;
      pr.correctionDelta = effect - pr.amountInReais;
      pr.months = [];
      pr.notes = [
        `Imputado em ${fmtDate(row.date)} (art. 354 do CC): R$ ${fmtMoney(row.toInterest)} em juros vencidos e R$ ${fmtMoney(row.toCapital)} em capital${row.excess > 0 ? `; excedente de R$ ${fmtMoney(row.excess)} em favor do devedor` : ''}. Efeito na data-base: R$ ${fmtMoney(effect)}.`,
      ];
    }
  }

  const saldoBruto = principalTotal + custasTotal - abatimentosUpdated;
  const condenacaoLiquida = Math.max(0, saldoBruto);
  if (saldoBruto < -0.005) {
    globalWarnings.push(
      'Os abatimentos atualizados superam o débito: há saldo credor em favor do executado, não refletido no total.'
    );
  }

  // Valor da causa atualizado desde o ajuizamento (ou data informada), pelo índice escolhido
  const caseValueFrom = caseInfo.caseValueDate || caseInfo.filingDate;
  const caseValueCache = new Map<string, { value: number; label: string }>();
  const updatedCaseValue = (correction: string | undefined, owner: string) => {
    const key = correction || '';
    const cached = caseValueCache.get(key);
    if (cached) return cached;
    const nominal = caseInfo.caseValue || 0;
    let out = { value: nominal, label: 'valor da causa' };
    if (nominal <= 0) {
      globalWarnings.push(`${owner}: valor da causa não informado (aba 1).`);
    } else if (key === 'NONE') {
      out = { value: nominal, label: 'valor da causa (sem correção)' };
    } else if (!caseValueFrom) {
      globalWarnings.push(`${owner}: informe a data do ajuizamento para atualizar o valor da causa.`);
      out = { value: nominal, label: 'valor da causa (não atualizado – falta a data do ajuizamento)' };
    } else {
      const regime: UpdateRegime | undefined = key
        ? {
            id: '__valor_causa__',
            name: 'Correção do valor da causa',
            description: '',
            proRataMode: fallbackRegime?.proRataMode || 'FULL_MONTH',
            includeStartMonth: fallbackRegime?.includeStartMonth ?? true,
            includeEndMonth: fallbackRegime?.includeEndMonth ?? false,
            defaultInterestStart: 'PARCEL_DATE',
            customInterestDate: '',
            periods: [
              {
                id: 'vc',
                label: 'Correção do valor da causa',
                startDate: '',
                endDate: '',
                correctionIndex: key,
                ignoreDeflation: false,
                interestType: 'NONE',
                fixedInterestRate: 0,
                interestCapitalization: 'SIMPLE',
                compensatoryRateMonthly: 0,
              },
            ],
          }
        : fallbackRegime;
      // Só correção: termo inicial dos juros inalcançável, para que nenhuma faixa acrescente juros
      // (faixas SELIC com índice prévio usam esse índice; sem ele, a SELIC é o único fator)
      const calc = calculateSingleAmount(nominal, caseValueFrom, baseDate, NO_INTEREST, regime, ctx);
      const how = key ? seriesLabel(key, ctx) : `correção do regime padrão (${regime?.name || '–'}), sem juros`;
      out = {
        value: calc.correctedAmount,
        label: `valor da causa de R$ ${fmtMoney(nominal)} atualizado desde ${fmtDate(caseValueFrom)} por ${how}`,
      };
    }
    caseValueCache.set(key, out);
    return out;
  };

  const updateFixed = (value: number, fromDate: string | undefined, regimeId: string | undefined) => {
    if (!fromDate || !baseDate) return null;
    const reg = (regimeId ? regimeMap.get(regimeId) : undefined) || fallbackRegime;
    if (!reg) return null;
    return calculateSingleAmount(value, fromDate, baseDate, fromDate, reg, ctx);
  };

  const finesResults: FineResult[] = fines
    .filter((f) => f.enabled)
    .map((fine) => {
      if (fine.type === 'ASTREINTES') {
        const days = Math.max(0, fine.days || 0);
        const raw = fine.rateOrAmount * days;
        let amount = raw;
        let detail = `${days} dia(s) × R$ ${fine.rateOrAmount.toFixed(2).replace('.', ',')}`;
        const upd = updateFixed(raw, fine.updateFromDate, fine.regimeId);
        if (upd) {
          amount = upd.subtotal;
          detail += ` (atualizado desde ${fmtDate(fine.updateFromDate!)})`;
        }
        return { fine, baseAmount: raw, amount, detail };
      }
      if (fine.base === 'VALOR_FIXO') {
        let amount = fine.rateOrAmount;
        let detail = 'Valor fixo';
        const upd = updateFixed(fine.rateOrAmount, fine.updateFromDate, fine.regimeId);
        if (upd) {
          amount = upd.subtotal;
          detail = `Valor fixo atualizado desde ${fmtDate(fine.updateFromDate!)}`;
        }
        return { fine, baseAmount: fine.rateOrAmount, amount, detail };
      }
      let baseAmount = principalTotal;
      let baseLabel = 'principal corrigido + juros';
      if (fine.base === 'VALOR_CAUSA') {
        const vc = updatedCaseValue(fine.caseValueCorrection, fine.name);
        baseAmount = vc.value;
        baseLabel = vc.label;
      } else if (fine.base === 'CONDENACAO_LIQUIDA') {
        baseAmount = condenacaoLiquida;
        baseLabel = 'saldo líquido após abatimentos';
      } else if (fine.base === 'APENAS_PRINCIPAL_CORRIGIDO') {
        baseAmount = principalCorrected;
        baseLabel = 'principal corrigido (sem juros)';
      } else if (fine.base === 'CONDENACAO_MAIS_CUSTAS') {
        baseAmount = principalTotal + custasTotal;
        baseLabel = 'condenação + ressarcimentos/custas';
      }
      return {
        fine,
        baseAmount,
        amount: baseAmount * (fine.rateOrAmount / 100),
        detail: `${fmtNum(fine.rateOrAmount)}% sobre ${baseLabel}`,
      };
    });

  const totalFines = finesResults.reduce((acc, f) => acc + f.amount, 0);
  // Multas marcadas para integrar a base dos honorários sobre a condenação
  const finesInFeeBase = finesResults
    .filter((f) => f.fine.includeInFeeBase)
    .reduce((acc, f) => acc + f.amount, 0);

  const feesResults: FeeResult[] = fees
    .filter((f) => f.enabled)
    .map((fee: AttorneyFee) => {
      let baseAmount = 0;
      let totalAmount = 0;
      let detail = '';
      if (fee.mode === 'FIXED') {
        baseAmount = fee.rateOrAmount;
        totalAmount = fee.rateOrAmount;
        detail = 'Valor certo';
        const upd = updateFixed(fee.rateOrAmount, fee.updateFromDate, fee.regimeId);
        if (upd) {
          totalAmount = upd.subtotal;
          detail = `Valor certo atualizado desde ${fmtDate(fee.updateFromDate!)}`;
        }
      } else {
        let baseLabel = 'condenação (principal + juros)';
        let addFines = true;
        switch (fee.base) {
          case 'CONDENACAO_LIQUIDA':
            baseAmount = condenacaoLiquida;
            baseLabel = 'saldo líquido após abatimentos';
            break;
          case 'CONDENACAO_MAIS_CUSTAS':
            baseAmount = principalTotal + custasTotal;
            baseLabel = 'condenação + ressarcimentos/custas';
            break;
          case 'CONDENACAO_MAIS_MULTAS':
            baseAmount = condenacaoLiquida + totalFines;
            baseLabel = 'saldo líquido + todas as multas';
            addFines = false;
            break;
          case 'APENAS_PRINCIPAL_CORRIGIDO':
            baseAmount = principalCorrected;
            baseLabel = 'principal corrigido (sem juros)';
            addFines = false;
            break;
          case 'VALOR_CAUSA': {
            const vc = updatedCaseValue(fee.caseValueCorrection, fee.name);
            baseAmount = vc.value;
            baseLabel = vc.label;
            addFines = false;
            break;
          }
          case 'CONDENACAO_TOTAL':
          default:
            baseAmount = principalTotal;
            break;
        }
        if (addFines && finesInFeeBase > 0) {
          baseAmount += finesInFeeBase;
          baseLabel += ` + multas integrantes da base (R$ ${fmtMoney(finesInFeeBase)})`;
        }
        totalAmount = baseAmount * (fee.rateOrAmount / 100);
        detail = `${fmtNum(fee.rateOrAmount)}% sobre ${baseLabel}`;
      }

      const activeSplits =
        fee.splits && fee.splits.length > 0
          ? fee.splits
          : [{ id: 'default-split', partyName: 'Executado', role: 'EXECUTADO' as const, sharePercent: 100 }];
      const shareSum = activeSplits.reduce((a, s) => a + (s.sharePercent || 0), 0);
      if (Math.abs(shareSum - 100) > 0.01) {
        globalWarnings.push(`${fee.name}: o rateio soma ${fmtNum(shareSum)}% (diferente de 100%).`);
      }
      const splits = activeSplits.map((split) => ({
        split,
        amount: totalAmount * ((split.sharePercent || 0) / 100),
      }));
      return { fee, baseAmount, totalAmount, detail, splits };
    });

  let totalFeesExecutado = 0;
  let totalFeesExequente = 0;
  for (const fr of feesResults) {
    for (const sp of fr.splits) {
      if (sp.split.role === 'EXEQUENTE') totalFeesExequente += sp.amount;
      else totalFeesExecutado += sp.amount;
    }
  }

  // Notas de critério (teto da SELIC): agrega apenas parcelas de crédito (exclui notas de imputação em abatimentos)
  const notes: string[] = [];
  const creditParcels = parcelResults.filter((pr) => pr.parcel.category !== 'ABATIMENTO');
  for (const pr of creditParcels) {
    for (const n of pr.notes) {
      if (notes.length >= 40) break;
      notes.push(`${pr.parcel.description || 'Parcela'} – ${n}`);
    }
  }
  const totalNotes = creditParcels.reduce((acc, pr) => acc + pr.notes.length, 0);
  if (totalNotes > notes.length) notes.push(`… e mais ${totalNotes - notes.length} nota(s) na auditoria das parcelas.`);

  // Destaque de honorários contratuais (art. 22, § 4º, da Lei 8.906/1994): reparte o crédito do exequente
  const creditorCredit = condenacaoLiquida + totalFines;
  const parcelSigned = new Map(parcelResults.map((pr) => [pr.parcel.id, pr.signedSubtotal]));
  const fineAmount = new Map(finesResults.map((fr) => [fr.fine.id, fr.amount]));
  const highlightResults: FeeHighlightResult[] = (state.feeHighlights || [])
    .filter((h) => h.enabled && h.percent > 0)
    .map((h) => {
      let baseAmount: number;
      let detail: string;
      if (h.scope === 'SELECTED') {
        const ps = h.parcelIds.filter((id) => parcelSigned.has(id));
        const fs = h.fineIds.filter((id) => fineAmount.has(id));
        const sum =
          ps.reduce((a, id) => a + (parcelSigned.get(id) || 0), 0) +
          fs.reduce((a, id) => a + (fineAmount.get(id) || 0), 0);
        baseAmount = Math.max(0, sum);
        const n = ps.length + fs.length;
        const names = [
          ...ps.map((id) => parcelResults.find((pr) => pr.parcel.id === id)?.parcel.description || 'parcela'),
          ...fs.map((id) => finesResults.find((fr) => fr.fine.id === id)?.fine.name || 'multa'),
        ];
        detail = `${fmtNum(h.percent)}% sobre ${
          n <= 4 ? `as verbas selecionadas (${names.join('; ')})` : `${n} verbas selecionadas`
        }`;
        if (n === 0) globalWarnings.push(`Destaque de honorários (${h.holderName || 'sem titular'}): nenhuma verba selecionada.`);
      } else {
        baseAmount = creditorCredit;
        detail = `${fmtNum(h.percent)}% sobre todas as verbas do crédito do exequente`;
      }
      return { highlight: h, baseAmount, amount: baseAmount * (h.percent / 100), detail };
    });
  const totalHighlights = highlightResults.reduce((a, h) => a + h.amount, 0);
  if (totalHighlights > creditorCredit + 0.005) {
    globalWarnings.push('Os destaques de honorários contratuais superam o crédito do exequente.');
  }

  const missingIndices: Record<string, string[]> = {};
  for (const [key, set] of ctx.missing) {
    missingIndices[seriesLabel(key, ctx)] = Array.from(set).sort();
  }
  for (const [label, months] of Object.entries(missingIndices)) {
    const list = months.map((m) => `${m.slice(5, 7)}/${m.slice(0, 4)}`);
    const shown = list.length > 6 ? `${list.slice(0, 3).join(', ')} … ${list.slice(-2).join(', ')}` : list.join(', ');
    globalWarnings.push(
      `${label}: ${months.length} competência(s) sem índice publicado na base (considerado 0%): ${shown}.`
    );
  }

  const rra = computeRraMonths(parcels, state.fazendaPublica, baseDate);
  if (
    state.fazendaPublica?.enabled &&
    state.fazendaPublica.recolhimentoIR &&
    state.fazendaPublica.tributacaoRRA &&
    rra.effectiveMonths <= 0 &&
    parcels.length > 0
  ) {
    globalWarnings.push(
      'Fazenda Pública / RRA: tributação por RRA marcada, mas a quantidade de meses está igual a zero.'
    );
  }

  return {
    baseDate,
    notes,
    paymentMethod,
    imputation,
    parcelResults,
    principalOriginal,
    principalCorrected,
    principalInterest,
    principalTotal,
    custasOriginal,
    custasCorrected,
    custasInterest,
    custasTotal,
    abatimentosOriginal,
    abatimentosUpdated,
    condenacaoLiquida,
    saldoBruto,
    finesResults,
    totalFines,
    feesResults,
    totalFeesExecutado,
    totalFeesExequente,
    grandTotalExecutado: condenacaoLiquida + totalFines + totalFeesExecutado,
    creditorCredit,
    highlightResults,
    totalHighlights,
    creditorNet: creditorCredit - totalHighlights,
    rra,
    warnings: globalWarnings,
    missingIndices,
  };
}

/**
 * Identifica se a parcela refere-se a 13º salário / gratificação natalina / abono anual,
 * que conta como 1 competência adicional por ano para fins de RRA (art. 36, § 2º, da IN RFB 1.500/2014).
 */
export function isThirteenthParcel(description: string): boolean {
  if (!description) return false;
  return (
    /\b13\s*(?:[º°ª]|o\b|\/\d{4}\b|\s+sal[aá]rio\b)/i.test(description) ||
    /\bd[eé]cimo\s+terceiro\b/i.test(description) ||
    /\bgratifica[cç][aã]o\s+natalina\b|\bgrat\.?\s*natalina\b/i.test(description) ||
    /\babono\s+anual\b/i.test(description) ||
    /\bparcela\s+extra\b/i.test(description)
  );
}

/**
 * Calcula automaticamente a quantidade de meses para tributação por RRA (art. 12-A da Lei 7.713/1988)
 * a partir das competências distintas das parcelas tributáveis (excluindo abatimentos, custas/ressarcimentos
 * e danos morais), somando +1 competência por ano em que houver parcela de 13º salário / abono anual.
 */
export function computeRraMonths(
  parcels: Parcel[],
  fazenda: FazendaPublicaInfo | undefined,
  baseDate: string
): RraResult {
  const allRegular = new Set<string>();
  const allThirteenth = new Set<string>();

  for (const p of parcels) {
    if (!p || !(Math.abs(p.amount || 0) > 0)) continue;
    if (
      p.category === 'ABATIMENTO' ||
      p.category === 'CUSTAS_RESSARCIMENTO' ||
      p.category === 'DANO_MORAL'
    ) {
      continue;
    }
    const parsed = parseYMD(p.date);
    if (!parsed || parsed.m < 1 || parsed.m > 12) continue;
    const ym = toYM(parsed.y, parsed.m);
    if (isThirteenthParcel(p.description)) {
      allThirteenth.add(`${parsed.y}-13`);
    } else {
      allRegular.add(ym);
    }
  }

  const baseYear = parseYMD(baseDate)?.y;
  const basePrefix = baseYear ? `${baseYear}-` : '';
  const currentYearMonths = basePrefix
    ? Array.from(allRegular).filter((k) => k.startsWith(basePrefix)).length +
      Array.from(allThirteenth).filter((k) => k.startsWith(basePrefix)).length
    : 0;

  const onlyPrior = !!fazenda?.rraApenasAnosAnteriores && !!basePrefix;
  const regKeys = Array.from(allRegular)
    .filter((k) => !onlyPrior || !k.startsWith(basePrefix))
    .sort();
  const thKeys = Array.from(allThirteenth)
    .filter((k) => !onlyPrior || !k.startsWith(basePrefix))
    .sort();

  const regularMonths = regKeys.length;
  const thirteenthMonths = thKeys.length;
  const autoMonths = regularMonths + thirteenthMonths;

  const displayYms = [...regKeys, ...thKeys.map((k) => `${k.slice(0, 4)}-12`)].sort();
  const firstMonth = displayYms[0] || null;
  const lastMonth = displayYms[displayYms.length - 1] || null;

  const isManual = fazenda?.rraMesesModo === 'MANUAL';
  const effectiveMonths = isManual ? Math.max(0, Number(fazenda?.rraMesesManual) || 0) : autoMonths;

  let detail = '';
  if (isManual) {
    detail = 'informado manualmente';
  } else if (autoMonths > 0 && firstMonth && lastMonth) {
    const range = firstMonth === lastMonth ? fmtYm(firstMonth) : `${fmtYm(firstMonth)} a ${fmtYm(lastMonth)}`;
    const parts: string[] = [];
    if (regularMonths > 0) {
      parts.push(`${regularMonths} ${regularMonths === 1 ? 'competência mensal' : 'competências mensais'}`);
    }
    if (thirteenthMonths > 0) {
      parts.push(
        regularMonths > 0
          ? `${thirteenthMonths} de 13º`
          : `${thirteenthMonths} ${thirteenthMonths === 1 ? 'competência de 13º' : 'competências de 13º'}`
      );
    }
    detail = `apuração automática pelas parcelas: ${parts.join(' + ')} (${range})`;
    if (onlyPrior && baseYear) {
      detail += ` – anos-calendário anteriores a ${baseYear}`;
    }
  }

  return {
    autoMonths,
    regularMonths,
    thirteenthMonths,
    currentYearMonths,
    firstMonth,
    lastMonth,
    effectiveMonths,
    detail,
  };
}

export function formatRraMonths(n: number): string {
  const v = Number.isFinite(n) ? Math.max(0, n) : 0;
  return `${fmtNum(v)} ${Math.abs(v - 1) < 1e-9 ? 'mês' : 'meses'}`;
}

function fmtDate(iso: string): string {
  const p = iso.split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso;
}

function fmtMoney(n: number): string {
  return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtNum(n: number): string {
  return n.toLocaleString('pt-BR', { maximumFractionDigits: 4 });
}
