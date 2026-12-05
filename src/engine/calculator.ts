import type {
  AttorneyFee,
  CalculationResult,
  CalculationState,
  CaseInfo,
  CorrectionIndex,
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

function enumerateMonths(startDate: string, endDate: string): Array<{ y: number; m: number; ym: string; fraction: number }> {
  const s = parseYMD(startDate);
  const e = parseYMD(endDate);
  if (!s || !e) return [];
  if (startDate > endDate) return [];

  const result: Array<{ y: number; m: number; ym: string; fraction: number }> = [];
  let cy = s.y;
  let cm = s.m;

  while (cy < e.y || (cy === e.y && cm <= e.m)) {
    const dim = daysInMonth(cy, cm);
    let fraction = 1;
    if (cy === s.y && cm === s.m && cy === e.y && cm === e.m) {
      fraction = Math.max(0, (e.d - s.d) / dim);
    } else if (cy === s.y && cm === s.m) {
      fraction = Math.max(0, (dim - s.d + 1) / dim);
    } else if (cy === e.y && cm === e.m) {
      fraction = Math.max(0, e.d / dim);
    }
    result.push({ y: cy, m: cm, ym: toYM(cy, cm), fraction });
    cm += 1;
    if (cm > 12) {
      cm = 1;
      cy += 1;
    }
  }
  return result;
}

function findMatchingPeriod(periods: RegimePeriod[], ym: string): RegimePeriod | null {
  if (periods.length === 0) return null;
  const monthMid = `${ym}-15`;
  for (const p of periods) {
    const afterStart = !p.startDate || monthMid >= p.startDate.slice(0, 7) + '-01' && (ym > p.startDate.slice(0, 7) || (ym === p.startDate.slice(0, 7) && Number(p.startDate.slice(8, 10)) <= 15));
    const beforeEnd = !p.endDate || ym < p.endDate.slice(0, 7) || (ym === p.endDate.slice(0, 7) && Number(p.endDate.slice(8, 10)) >= 15);
    if (afterStart && beforeEnd) return p;
  }
  // Fallback por comparação simples de ano-mês
  for (const p of periods) {
    const sYm = p.startDate ? p.startDate.slice(0, 7) : '0000-00';
    const eYm = p.endDate ? p.endDate.slice(0, 7) : '9999-99';
    if (ym >= sYm && ym <= eYm) return p;
  }
  return periods[periods.length - 1];
}

function getSeriesRate(
  db: IndicesDatabase | null,
  key: CorrectionIndex | 'POUPANCA' | 'TAXA_LEGAL',
  ym: string
): { rate: number; missing: boolean } {
  if (key === 'NONE' || !db) return { rate: 0, missing: false };
  const serie = db.series[key];
  if (!serie) return { rate: 0, missing: true };
  if (ym in serie) {
    return { rate: serie[ym], missing: false };
  }
  return { rate: 0, missing: true };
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

export function calculateSingleAmount(
  amount: number,
  startDate: string,
  endDate: string,
  interestStartDate: string,
  regime: UpdateRegime,
  db: IndicesDatabase | null
): {
  correctionFactor: number;
  correctedAmount: number;
  interestAmount: number;
  compensatoryAmount: number;
  totalInterestRatePercent: number;
  subtotal: number;
  months: MonthDetail[];
  warnings: string[];
} {
  if (!startDate || !endDate || startDate >= endDate || amount === 0) {
    return {
      correctionFactor: 1,
      correctedAmount: amount,
      interestAmount: 0,
      compensatoryAmount: 0,
      totalInterestRatePercent: 0,
      subtotal: amount,
      months: [],
      warnings: [],
    };
  }

  const monthList = enumerateMonths(startDate, endDate);
  // Em cálculo judicial mensal cheio (Projefweb), o mês da data-base em curso geralmente ainda não tem índice publicado
  // ou aplica-se do mês inicial até o mês anterior ao mês-base. Aqui aplicamos cada mês da faixa; se o índice do último mês não existir, sinalizamos sem distorcer.
  const warnings: string[] = [];
  const details: MonthDetail[] = [];

  let correctionFactor = 1;
  let simpleInterestRateSum = 0; // em decimal (ex.: 0.01 = 1%)
  let compoundInterestFactor = 1;
  let hasCompound = false;
  let compensatoryRateSum = 0;
  let selicSum = 0; // SELIC no Brasil (STJ/EC 113) acumula por soma simples mensal
  let missingCount = 0;

  const interestStartYm = interestStartDate ? interestStartDate.slice(0, 7) : startDate.slice(0, 7);

  for (let i = 0; i < monthList.length; i++) {
    const item = monthList[i];
    // No modo FULL_MONTH, não aplicamos o próprio mês final se for dia 1º ou se já estivermos no mês final e não houver fração
    const isLastMonth = i === monthList.length - 1;
    const weight = regime.proRataMode === 'PRO_RATA_DIE' ? item.fraction : isLastMonth && monthList.length > 1 ? 0 : 1;

    if (weight <= 0) continue;

    const period = findMatchingPeriod(regime.periods, item.ym);
    if (!period) continue;

    let corrRate = 0;
    let missingWarn = false;

    const isSelicEnglobada = period.correctionIndex === 'SELIC' || period.interestType === 'SELIC';

    if (isSelicEnglobada) {
      // SELIC engloba correção + juros (vedada cumulação com outro índice/juros no mesmo mês)
      const { rate, missing } = getSeriesRate(db, 'SELIC', item.ym);
      if (missing) {
        missingWarn = true;
        missingCount += 1;
      }
      const appliedSelic = rate * weight;
      selicSum += appliedSelic / 100;
      details.push({
        month: item.ym,
        periodLabel: period.label || 'SELIC',
        correctionIndex: 'SELIC',
        correctionRate: appliedSelic,
        correctionFactor: correctionFactor * (1 + selicSum),
        interestType: 'SELIC',
        interestRate: 0,
        compensatoryRate: 0,
        correctedBalance: amount * correctionFactor * (1 + selicSum),
        interestAccruedMonth: 0,
        missingIndexWarning: missingWarn,
      });
      continue;
    }

    // 1) Correção monetária mensal
    if (period.correctionIndex !== 'NONE') {
      const { rate, missing } = getSeriesRate(db, period.correctionIndex, item.ym);
      if (missing) {
        missingWarn = true;
        missingCount += 1;
      }
      let effectiveRate = rate;
      if (period.ignoreDeflation && effectiveRate < 0) {
        effectiveRate = 0;
      }
      corrRate = effectiveRate * weight;
      correctionFactor *= 1 + corrRate / 100;
    }

    // 2) Juros moratórios (só a partir do marco inicial de juros)
    let intRate = 0;
    const interestActive = item.ym >= interestStartYm;
    if (interestActive && period.interestType !== 'NONE') {
      if (period.interestType === 'FIXED_MONTHLY') {
        intRate = period.fixedInterestRate * weight;
      } else if (period.interestType === 'FIXED_ANNUAL') {
        intRate = (period.fixedInterestRate / 12) * weight;
      } else if (period.interestType === 'TAXA_LEGAL') {
        const { rate, missing } = getSeriesRate(db, 'TAXA_LEGAL', item.ym);
        if (missing) {
          missingWarn = true;
          missingCount += 1;
        }
        intRate = Math.max(0, rate) * weight;
      } else if (period.interestType === 'POUPANCA') {
        const { rate, missing } = getSeriesRate(db, 'POUPANCA', item.ym);
        if (missing) {
          missingWarn = true;
          missingCount += 1;
        }
        intRate = Math.max(0, rate) * weight;
      }

      if (period.interestCapitalization === 'COMPOUND') {
        hasCompound = true;
        compoundInterestFactor *= 1 + intRate / 100;
      } else {
        simpleInterestRateSum += intRate / 100;
      }
    }

    // 3) Juros compensatórios opcionais
    let compRate = 0;
    if (interestActive && period.compensatoryRateMonthly > 0) {
      compRate = period.compensatoryRateMonthly * weight;
      compensatoryRateSum += compRate / 100;
    }

    const curCorrected = amount * correctionFactor;
    details.push({
      month: item.ym,
      periodLabel: period.label || period.correctionIndex,
      correctionIndex: period.correctionIndex,
      correctionRate: corrRate,
      correctionFactor,
      interestType: interestActive ? period.interestType : 'NONE',
      interestRate: intRate,
      compensatoryRate: compRate,
      correctedBalance: curCorrected,
      interestAccruedMonth: curCorrected * ((intRate + compRate) / 100),
      missingIndexWarning: missingWarn,
    });
  }

  // Consolidação: se houve trecho SELIC após correção prévia, aplica SELIC acumulada sobre o principal já corrigido
  const baseCorrected = amount * correctionFactor;
  const selicAmount = baseCorrected * selicSum;
  const correctedAmount = baseCorrected + selicAmount;

  const compoundRateDecimal = hasCompound ? compoundInterestFactor - 1 : 0;
  const totalInterestDecimal = simpleInterestRateSum + compoundRateDecimal;
  const interestAmount = baseCorrected * totalInterestDecimal;
  const compensatoryAmount = baseCorrected * compensatoryRateSum;
  const subtotal = correctedAmount + interestAmount + compensatoryAmount;

  if (missingCount > 0) {
    warnings.push(
      `${missingCount} mês(es) sem índice oficial publicado para a competência (considerado 0%).`
    );
  }

  return {
    correctionFactor: correctionFactor * (1 + selicSum),
    correctedAmount,
    interestAmount,
    compensatoryAmount,
    totalInterestRatePercent: (totalInterestDecimal + compensatoryRateSum) * 100,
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

  const regimeMap = new Map<string, UpdateRegime>();
  for (const r of regimes) regimeMap.set(r.id, r);
  const fallbackRegime = regimeMap.get(defaultRegimeId) || regimes[0];

  const parcelResults: ParcelResult[] = parcels.map((parcel) => {
    const regime = regimeMap.get(parcel.regimeId) || fallbackRegime;
    const effInterestStart = resolveInterestStartDate(parcel, regime, caseInfo);
    const calc = calculateSingleAmount(
      Math.abs(parcel.amount),
      parcel.date,
      baseDate,
      effInterestStart,
      regime,
      db
    );
    const isAbatimento = parcel.category === 'ABATIMENTO';
    const signedSubtotal = isAbatimento ? -calc.subtotal : calc.subtotal;

    return {
      parcel,
      regimeName: regime?.name || 'Sem regime',
      effectiveInterestStart: effInterestStart,
      originalAmount: Math.abs(parcel.amount),
      correctionFactor: calc.correctionFactor,
      correctedAmount: calc.correctedAmount,
      correctionDelta: calc.correctedAmount - Math.abs(parcel.amount),
      totalInterestRatePercent: calc.totalInterestRatePercent,
      interestAmount: calc.interestAmount,
      compensatoryAmount: calc.compensatoryAmount,
      subtotal: calc.subtotal,
      signedSubtotal,
      months: calc.months,
      warnings: calc.warnings,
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
      abatimentosOriginal += pr.originalAmount;
      abatimentosUpdated += pr.subtotal;
    } else if (pr.parcel.category === 'CUSTAS_RESSARCIMENTO') {
      custasOriginal += pr.originalAmount;
      custasCorrected += pr.correctedAmount;
      custasInterest += pr.interestAmount + pr.compensatoryAmount;
      custasTotal += pr.subtotal;
    } else {
      principalOriginal += pr.originalAmount;
      principalCorrected += pr.correctedAmount;
      principalInterest += pr.interestAmount + pr.compensatoryAmount;
      principalTotal += pr.subtotal;
    }
    if (pr.warnings.length > 0 && globalWarnings.length < 5) {
      globalWarnings.push(`${pr.parcel.description || 'Parcela'}: ${pr.warnings[0]}`);
    }
  }

  const condenacaoLiquida = Math.max(0, principalTotal + custasTotal - abatimentosUpdated);

  // Multas processuais
  const finesResults: FineResult[] = fines
    .filter((f) => f.enabled)
    .map((fine) => {
      if (fine.type === 'ASTREINTES') {
        const days = Math.max(0, fine.days || 0);
        const raw = fine.rateOrAmount * days;
        let amount = raw;
        let detail = `${days} dia(s) × R$ ${fine.rateOrAmount.toFixed(2)}`;
        if (fine.updateFromDate && fine.regimeId && regimeMap.has(fine.regimeId)) {
          const r = regimeMap.get(fine.regimeId)!;
          const upd = calculateSingleAmount(raw, fine.updateFromDate, baseDate, fine.updateFromDate, r, db);
          amount = upd.subtotal;
          detail += ` (atualizado desde ${fine.updateFromDate})`;
        }
        return { fine, baseAmount: raw, amount, detail };
      }

      if (fine.base === 'VALOR_FIXO') {
        let amount = fine.rateOrAmount;
        let detail = 'Valor fixo';
        if (fine.updateFromDate && fine.regimeId && regimeMap.has(fine.regimeId)) {
          const r = regimeMap.get(fine.regimeId)!;
          const upd = calculateSingleAmount(
            fine.rateOrAmount,
            fine.updateFromDate,
            baseDate,
            fine.updateFromDate,
            r,
            db
          );
          amount = upd.subtotal;
          detail = `Valor fixo atualizado desde ${fine.updateFromDate}`;
        }
        return { fine, baseAmount: fine.rateOrAmount, amount, detail };
      }

      let baseAmount = principalTotal;
      let baseLabel = 'Principal corrigido + juros';
      if (fine.base === 'CONDENACAO_LIQUIDA') {
        baseAmount = condenacaoLiquida;
        baseLabel = 'Saldo líquido após abatimentos';
      } else if (fine.base === 'APENAS_PRINCIPAL_CORRIGIDO') {
        baseAmount = principalCorrected;
        baseLabel = 'Principal corrigido (sem juros)';
      } else if (fine.base === 'CONDENACAO_MAIS_CUSTAS') {
        baseAmount = principalTotal + custasTotal;
        baseLabel = 'Condenação + ressarcimentos/custas';
      }

      const amount = baseAmount * (fine.rateOrAmount / 100);
      return {
        fine,
        baseAmount,
        amount,
        detail: `${fine.rateOrAmount}% sobre ${baseLabel}`,
      };
    });

  const totalFines = finesResults.reduce((acc, f) => acc + f.amount, 0);

  // Valor da causa atualizado (caso usado como base de honorários)
  let updatedCaseValue = caseInfo.caseValue || 0;
  if (updatedCaseValue > 0 && caseInfo.caseValueDate && fallbackRegime) {
    const upd = calculateSingleAmount(
      updatedCaseValue,
      caseInfo.caseValueDate,
      baseDate,
      caseInfo.caseValueDate,
      fallbackRegime,
      db
    );
    updatedCaseValue = upd.correctedAmount;
  }

  // Honorários advocatícios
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
        if (fee.updateFromDate && fee.regimeId && regimeMap.has(fee.regimeId)) {
          const r = regimeMap.get(fee.regimeId)!;
          const upd = calculateSingleAmount(
            fee.rateOrAmount,
            fee.updateFromDate,
            baseDate,
            fee.updateFromDate,
            r,
            db
          );
          totalAmount = upd.subtotal;
          detail = `Valor certo atualizado desde ${fee.updateFromDate}`;
        }
      } else {
        let baseLabel = 'Condenação (principal + juros)';
        switch (fee.base) {
          case 'CONDENACAO_LIQUIDA':
            baseAmount = condenacaoLiquida;
            baseLabel = 'Saldo líquido após abatimentos';
            break;
          case 'CONDENACAO_MAIS_CUSTAS':
            baseAmount = principalTotal + custasTotal;
            baseLabel = 'Condenação + ressarcimentos/custas';
            break;
          case 'CONDENACAO_MAIS_MULTAS':
            baseAmount = condenacaoLiquida + totalFines;
            baseLabel = 'Saldo líquido + multas processuais';
            break;
          case 'APENAS_PRINCIPAL_CORRIGIDO':
            baseAmount = principalCorrected;
            baseLabel = 'Principal corrigido (sem juros)';
            break;
          case 'VALOR_CAUSA':
            baseAmount = updatedCaseValue;
            baseLabel = 'Valor da causa atualizado';
            break;
          case 'CONDENACAO_TOTAL':
          default:
            baseAmount = principalTotal;
            break;
        }
        totalAmount = baseAmount * (fee.rateOrAmount / 100);
        detail = `${fee.rateOrAmount}% sobre ${baseLabel}`;
      }

      const activeSplits =
        fee.splits && fee.splits.length > 0
          ? fee.splits
          : [
              {
                id: 'default-split',
                partyName: 'Executado (100%)',
                role: 'EXECUTADO' as const,
                sharePercent: 100,
              },
            ];

      const splits = activeSplits.map((split) => ({
        split,
        amount: totalAmount * (split.sharePercent / 100),
      }));

      return { fee, baseAmount, totalAmount, detail, splits };
    });

  let totalFeesExecutado = 0;
  let totalFeesExequente = 0;
  for (const fr of feesResults) {
    for (const sp of fr.splits) {
      if (sp.split.role === 'EXEQUENTE') {
        totalFeesExequente += sp.amount;
      } else {
        totalFeesExecutado += sp.amount;
      }
    }
  }

  const grandTotalExecutado = condenacaoLiquida + totalFines + totalFeesExecutado;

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
    finesResults,
    totalFines,
    feesResults,
    totalFeesExecutado,
    totalFeesExequente,
    grandTotalExecutado,
    warnings: globalWarnings,
  };
}
