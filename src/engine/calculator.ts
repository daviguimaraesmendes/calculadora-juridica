import type {
  AttorneyFee,
  CalculationResult,
  CalculationState,
  CaseInfo,
  FeeResult,
  FineResult,
  IndicesDatabase,
  InterestStartMode,
  MonthDetail,
  Parcel,
  ParcelResult,
  RegimePeriod,
  UpdateRegime,
} from '../types/calculator';
import { currencyAt, divisorToReal, REAL_START } from './currency';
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
  correctedAmount: number;
  interestAmount: number;
  compensatoryAmount: number;
  totalInterestRatePercent: number;
  subtotal: number;
  months: MonthDetail[];
  warnings: string[];
}

export function calculateSingleAmount(
  amount: number,
  startDate: string,
  endDate: string,
  interestStartDate: string,
  regime: UpdateRegime | undefined,
  ctx: CalcContext
): SingleAmountResult {
  const identity: SingleAmountResult = {
    correctionFactor: 1,
    correctedAmount: amount,
    interestAmount: 0,
    compensatoryAmount: 0,
    totalInterestRatePercent: 0,
    subtotal: amount,
    months: [],
    warnings: [],
  };
  if (!regime || !startDate || !endDate || startDate >= endDate || amount === 0) {
    if (!regime && amount !== 0) identity.warnings.push('Regime de atualização inexistente.');
    return identity;
  }

  const slots = enumerateMonths(startDate, endDate);
  const warnings: string[] = [];
  const details: MonthDetail[] = [];
  const proRata = regime.proRataMode === 'PRO_RATA_DIE';
  const includeStart = regime.includeStartMonth ?? true;
  const includeEnd = regime.includeEndMonth ?? false;

  const is = parseYMD(interestStartDate || startDate)!;
  const interestStartYm = toYM(is.y, is.m);

  let correctionFactor = 1;
  let simpleInterest = 0; // decimal acumulado (juros simples)
  let compoundInterestFactor = 1;
  let compensatorySum = 0;
  let selicSimple = 0;
  let selicCompound = 1;
  let interestBeforeSelic: number | null = null;
  let consolidatedSelic = false;
  let gapMonths = 0;
  let missingMonths = 0;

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
    if (!period) {
      gapMonths += 1;
      continue;
    }

    let missingWarn = false;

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
      const factorNow = correctionFactor * (1 + selicAcc);
      details.push({
        month: slot.ym,
        periodLabel: period.label || 'SELIC',
        correctionIndex: preWeight > 0 && selicWeight === 0 ? pre : 'SELIC',
        correctionRate: preWeight > 0 ? preRate * preWeight + selicRate : selicRate,
        correctionFactor: factorNow,
        interestType: 'SELIC',
        interestRate: 0,
        compensatoryRate: 0,
        correctedBalance: amount * factorNow,
        interestAccruedMonth: 0,
        weight,
        missingIndexWarning: missingWarn,
      });
      continue;
    }

    // 1) Correção monetária (capitalizada; pro rata exponencial)
    let corrRate = 0;
    if (period.correctionIndex && period.correctionIndex !== 'NONE') {
      const r = correctionRateFor(period.correctionIndex, period, slot.ym, ctx);
      if (r.missing) missingWarn = true;
      let eff = r.rate;
      if (period.ignoreDeflation && eff < 0) eff = 0;
      const monthFactor = Math.pow(1 + eff / 100, weight);
      corrRate = (monthFactor - 1) * 100;
      correctionFactor *= monthFactor;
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
      } else {
        intRate = r.rate * interestWeight;
        simpleInterest += intRate / 100;
      }
    }

    // 3) Juros compensatórios (simples)
    let compRate = 0;
    if (interestWeight > 0 && period.compensatoryRateMonthly > 0) {
      compRate = period.compensatoryRateMonthly * interestWeight;
      compensatorySum += compRate / 100;
    }

    if (missingWarn) missingMonths += 1;
    const curCorrected = amount * correctionFactor;
    details.push({
      month: slot.ym,
      periodLabel: period.label || seriesLabel(period.correctionIndex, ctx),
      correctionIndex: period.correctionIndex,
      correctionRate: corrRate,
      correctionFactor,
      interestType: interestWeight > 0 ? period.interestType : 'NONE',
      interestRate: intRate,
      compensatoryRate: compRate,
      correctedBalance: curCorrected,
      interestAccruedMonth: curCorrected * ((intRate + compRate) / 100),
      weight,
      missingIndexWarning: missingWarn,
    });
  }

  const baseCorrected = amount * correctionFactor;
  const totalInterestDecimal = simpleInterest + (compoundInterestFactor - 1);
  const selicDecimal = selicSimple + (selicCompound - 1);
  const selicBase =
    consolidatedSelic && interestBeforeSelic !== null
      ? baseCorrected * (1 + interestBeforeSelic)
      : baseCorrected;
  const correctedAmount = baseCorrected + selicBase * selicDecimal;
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
    correctedAmount,
    interestAmount,
    compensatoryAmount,
    totalInterestRatePercent: (totalInterestDecimal + compensatorySum) * 100,
    subtotal,
    months: details,
    warnings,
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
    if (baseDate && pr.parcel.date && pr.parcel.date > baseDate) {
      globalWarnings.push(
        `${pr.parcel.description || 'Parcela'}: data posterior à data-base (não atualizada).`
      );
    }
  }

  const saldoBruto = principalTotal + custasTotal - abatimentosUpdated;
  const condenacaoLiquida = Math.max(0, saldoBruto);
  if (saldoBruto < -0.005) {
    globalWarnings.push(
      'Os abatimentos atualizados superam o débito: há saldo credor em favor do executado, não refletido no total.'
    );
  }

  const updateFixed = (value: number, fromDate: string | undefined, regimeId: string | undefined) => {
    if (!fromDate || !regimeId || !regimeMap.has(regimeId)) return null;
    return calculateSingleAmount(value, fromDate, baseDate, fromDate, regimeMap.get(regimeId), ctx);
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
      if (fine.base === 'CONDENACAO_LIQUIDA') {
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

  let updatedCaseValue = caseInfo.caseValue || 0;
  const caseValueFrom = caseInfo.caseValueDate || caseInfo.filingDate;
  if (updatedCaseValue > 0 && caseValueFrom && fallbackRegime) {
    updatedCaseValue = calculateSingleAmount(
      updatedCaseValue,
      caseValueFrom,
      baseDate,
      caseValueFrom,
      fallbackRegime,
      ctx
    ).correctedAmount;
  }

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
            baseLabel = 'saldo líquido + multas processuais';
            break;
          case 'APENAS_PRINCIPAL_CORRIGIDO':
            baseAmount = principalCorrected;
            baseLabel = 'principal corrigido (sem juros)';
            break;
          case 'VALOR_CAUSA':
            baseAmount = updatedCaseValue;
            baseLabel = 'valor da causa atualizado';
            break;
          case 'CONDENACAO_TOTAL':
          default:
            baseAmount = principalTotal;
            break;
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

  return {
    baseDate,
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
    warnings: globalWarnings,
    missingIndices,
  };
}

function fmtDate(iso: string): string {
  const p = iso.split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso;
}

function fmtNum(n: number): string {
  return n.toLocaleString('pt-BR', { maximumFractionDigits: 4 });
}
