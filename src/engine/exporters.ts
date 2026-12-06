import type {
  CalculationResult,
  CalculationState,
  ExportOptions,
  IndicesDatabase,
  RegimePeriod,
  UpdateRegime,
} from '../types/calculator';
import { makeSeriesContext, seriesLabel, type SeriesContext } from './series';
import { downloadFile, formatBRL, formatDateBR, formatYMBR } from '../utils/format';
import { calcLink, contentHash } from '../utils/cloudCalc';

/** O identificador só sai se a versão na nuvem for idêntica à que está sendo exportada. */
export function printableCalcId(state: CalculationState): string | null {
  if (!state.exportOptions.showCalcId || !state.calcId || !state.cloudSavedAt) return null;
  return contentHash(state) === state.cloudSavedHash ? state.calcId : null;
}

/** Cálculo salvo do qual este foi copiado (só sai junto com a opção de identificador). */
export function printableBasedOn(state: CalculationState): string | null {
  if (!state.exportOptions.showCalcId || !state.basedOn?.id) return null;
  return state.basedOn.id;
}

export const CATEGORY_LABELS: Record<string, string> = {
  PRINCIPAL: 'Principal',
  DANO_MATERIAL: 'Dano Material',
  DANO_MORAL: 'Dano Moral',
  ALUGUEL_PENSAO: 'Aluguel / Pensão / Prestação',
  CUSTAS_RESSARCIMENTO: 'Custas / Ressarcimento',
  ABATIMENTO: 'Abatimento / Pagamento Parcial',
};

const INTEREST_START_LABELS: Record<string, string> = {
  PARCEL_DATE: 'data de cada parcela',
  CITACAO: 'citação',
  AJUIZAMENTO: 'ajuizamento',
  TRANSITO: 'trânsito em julgado',
  CUSTOM: 'data fixa',
};

function pct(n: number): string {
  return `${n.toLocaleString('pt-BR', { maximumFractionDigits: 4 })}%`;
}

export function describePaymentMethod(state: CalculationState): string | null {
  if (!state.parcels.some((p) => p.category === 'ABATIMENTO')) return null;
  return state.paymentMethod === 'ART_354'
    ? 'Imputação na data de cada pagamento (arts. 354 e 355 do CC): primeiro nos juros vencidos, depois no capital, das parcelas mais antigas para as mais recentes; juros vencidos não pagos seguem só com correção monetária. Nas faixas de SELIC englobada, a SELIC acumulada é tratada como juros (art. 406 do CC).'
    : 'Atualização em paralelo: débito e pagamentos atualizados até a data-base e os pagamentos atualizados subtraídos do total.';
}

const CAP_NOTE = ' – limitado à SELIC do período (se a soma de correção e juros a superar, aplica-se a SELIC)';

export function describeCorrection(p: RegimePeriod, ctx: SeriesContext): string {
  const capped = p.capBySelic && p.correctionIndex !== 'SELIC' && p.interestType !== 'SELIC';
  return describeCorrectionBase(p, ctx) + (capped ? CAP_NOTE : '');
}

function describeCorrectionBase(p: RegimePeriod, ctx: SeriesContext): string {
  if (p.correctionIndex === 'SELIC' || p.interestType === 'SELIC') {
    const parts = [
      `SELIC englobada (${p.selicAccumulation === 'COMPOUND' ? 'acumulação composta' : 'acumulação simples'}`,
    ];
    if (p.selicBase === 'CONSOLIDATED') parts.push('sobre o valor consolidado');
    let s = parts.join(', ') + ')';
    if (p.preInterestCorrection) s += `; antes do termo inicial dos juros: ${seriesLabel(p.preInterestCorrection, ctx)}`;
    return s;
  }
  if (!p.correctionIndex || p.correctionIndex === 'NONE') return 'Sem correção monetária';
  if (p.correctionIndex === 'FIXED')
    return `Taxa fixa de ${pct(p.fixedCorrectionRate || 0)} ${p.fixedCorrectionUnit === 'ANNUAL' ? 'a.a.' : 'a.m.'}`;
  return seriesLabel(p.correctionIndex, ctx) + (p.ignoreDeflation ? ' (sem deflação)' : '');
}

export function describeInterest(p: RegimePeriod, ctx: SeriesContext): string {
  if (p.correctionIndex === 'SELIC' || p.interestType === 'SELIC') return 'Incluídos na SELIC';
  const cap = p.interestCapitalization === 'COMPOUND' ? 'compostos' : 'simples';
  let s: string;
  switch (p.interestType) {
    case 'NONE':
    case '':
      s = 'Sem juros';
      break;
    case 'FIXED_MONTHLY':
      s = `${pct(p.fixedInterestRate)} a.m. (${cap})`;
      break;
    case 'FIXED_ANNUAL':
      s = `${pct(p.fixedInterestRate)} a.a. (${cap})`;
      break;
    default: {
      const share = p.interestPercentOfSeries ?? 100;
      s = `${share !== 100 ? `${pct(share)} da ` : ''}${seriesLabel(p.interestType, ctx)} (${cap})`;
    }
  }
  if (p.compensatoryRateMonthly > 0) s += ` + compensatórios de ${pct(p.compensatoryRateMonthly)} a.m.`;
  return s;
}

export function describeRegimeRules(r: UpdateRegime): string {
  const parts = [
    `Juros desde: ${INTEREST_START_LABELS[r.defaultInterestStart] || r.defaultInterestStart}${
      r.defaultInterestStart === 'CUSTOM' && r.customInterestDate ? ` (${formatDateBR(r.customInterestDate)})` : ''
    }`,
  ];
  if (r.proRataMode === 'PRO_RATA_DIE') parts.push('apuração pro rata die');
  else {
    parts.push('apuração por mês cheio');
    parts.push(
      `índice do mês da parcela ${r.includeStartMonth ?? true ? 'aplicado' : 'não aplicado'}; do mês da data-base ${r.includeEndMonth ?? false ? 'aplicado' : 'não aplicado'}`
    );
  }
  return parts.join(' · ');
}

export function periodRange(p: RegimePeriod): string {
  const a = p.startDate ? formatDateBR(p.startDate) : 'origem';
  const b = p.endDate ? formatDateBR(p.endDate) : 'data-base';
  return `${a} a ${b}`;
}

/** Regimes efetivamente usados por parcelas, multas e honorários. */
export function usedRegimes(state: CalculationState): UpdateRegime[] {
  const ids = new Set<string>();
  const valid = new Set(state.regimes.map((r) => r.id));
  for (const p of state.parcels) ids.add(valid.has(p.regimeId) ? p.regimeId : state.defaultRegimeId);
  for (const f of state.fines) if (f.enabled && f.updateFromDate && f.regimeId) ids.add(f.regimeId);
  for (const f of state.fees) if (f.enabled && f.mode === 'FIXED' && f.updateFromDate && f.regimeId) ids.add(f.regimeId);
  return state.regimes.filter((r) => ids.has(r.id));
}

export function exportSlug(state: CalculationState, opts: ExportOptions): string {
  const base = opts.showProcessData && state.caseInfo.processNumber ? state.caseInfo.processNumber : '';
  const slug = base.replace(/[^0-9a-zA-Z_-]+/g, '-').replace(/^-|-$/g, '');
  return slug ? `demonstrativo-${slug}` : 'demonstrativo-calculo';
}

export function printTitle(state: CalculationState, opts: ExportOptions): string {
  const n = opts.showProcessData ? state.caseInfo.processNumber : '';
  return n ? `Demonstrativo de cálculo – ${n}` : 'Demonstrativo de cálculo';
}

type Row = Array<string | number | null>;

interface Sheets {
  header: Row[];
  parcels: Row[];
  summary: Row[];
  criteria: Row[];
  imputation: Row[];
  audit: Row[];
}

function partyLine(state: CalculationState, role: 'EXEQUENTE' | 'EXECUTADO', opts: ExportOptions): string {
  return state.caseInfo.parties
    .filter((p) => p.role === role && p.name)
    .map((p) => (opts.showPartyDocuments && p.document ? `${p.name} (${p.document})` : p.name))
    .join('; ');
}

export function buildExportRows(
  state: CalculationState,
  result: CalculationResult,
  db: IndicesDatabase | null
): Sheets {
  const opts = state.exportOptions;
  const ctx = makeSeriesContext(db, state.customSeries);
  const ci = state.caseInfo;
  const header: Row[] = [];
  if (opts.headerText) header.push([opts.headerText]);
  header.push(['DEMONSTRATIVO DISCRIMINADO E ATUALIZADO DO DÉBITO']);
  const cid = printableCalcId(state);
  if (cid) {
    header.push(['Identificador do cálculo', cid]);
    header.push(['Reabrir o cálculo em', calcLink(cid)]);
  }
  const origin = printableBasedOn(state);
  if (origin) header.push(['Elaborado a partir do cálculo', origin]);
  if (opts.showTitle && state.title) header.push(['Cálculo', state.title]);
  if (opts.showProcessData) {
    if (ci.processNumber) header.push(['Processo', ci.processNumber]);
    if (ci.court) header.push(['Juízo', ci.court]);
    if (ci.phase) header.push(['Fase', ci.phase]);
  }
  if (opts.showParties) {
    const ex = partyLine(state, 'EXEQUENTE', opts);
    const ed = partyLine(state, 'EXECUTADO', opts);
    if (ex) header.push(['Exequente(s)', ex]);
    if (ed) header.push(['Executado(s)', ed]);
  }
  header.push(['Data-base', formatDateBR(ci.baseDate)]);
  if (ci.citationDate) header.push(['Citação', formatDateBR(ci.citationDate)]);
  if (opts.showNotes && ci.notes) header.push(['Notas', ci.notes]);
  const r = state.responsible;
  if (opts.showResponsible && r.name) {
    header.push(['Responsável', [r.name, r.qualification].filter(Boolean).join(' – ')]);
    if (opts.showResponsibleRegistration && r.registration) header.push(['Registro', r.registration]);
    if (opts.showResponsibleOrganization && r.organization) header.push(['Organização', r.organization]);
    if (opts.showResponsibleContact && (r.email || r.phone))
      header.push(['Contato', [r.email, r.phone].filter(Boolean).join(' · ')]);
  }

  const parcels: Row[] = [
    ['Data', 'Categoria', 'Descrição', 'Regime', 'Juros desde', 'Moeda', 'Valor original', 'Valor em R$', 'Fator', 'Corrigido', 'Juros (%)', 'Juros (R$)', 'Subtotal'],
  ];
  for (const pr of result.parcelResults) {
    parcels.push([
      formatDateBR(pr.parcel.date),
      CATEGORY_LABELS[pr.parcel.category] || pr.parcel.category,
      pr.parcel.description || '',
      pr.regimeName,
      formatDateBR(pr.effectiveInterestStart),
      pr.originalCurrency,
      round(pr.originalAmount, 2),
      round(pr.amountInReais, 2),
      round(pr.correctionFactor, 6),
      round(pr.correctedAmount, 2),
      round(pr.totalInterestRatePercent, 4),
      round(pr.interestAmount + pr.compensatoryAmount, 2),
      round(pr.signedSubtotal, 2),
    ]);
  }

  const summary: Row[] = [
    ['Principal – valor histórico (R$)', round(result.principalOriginal, 2)],
    ['Principal – corrigido', round(result.principalCorrected, 2)],
    ['Juros sobre o principal', round(result.principalInterest, 2)],
    ['Ressarcimentos / custas atualizados', round(result.custasTotal, 2)],
    [
      result.paymentMethod === 'ART_354'
        ? '(−) Pagamentos imputados na data (art. 354 CC) – efeito na data-base'
        : '(−) Abatimentos atualizados',
      round(-result.abatimentosUpdated, 2),
    ],
    ['Subtotal líquido da condenação', round(result.condenacaoLiquida, 2)],
  ];
  for (const f of result.finesResults) summary.push([`(+) ${f.fine.name} – ${f.detail}`, round(f.amount, 2)]);
  for (const f of result.feesResults) {
    for (const sp of f.splits) {
      summary.push([
        `${sp.split.role === 'EXEQUENTE' ? '(a cargo do exequente) ' : '(+) '}${f.fee.name}${f.splits.length > 1 ? ` – ${sp.split.partyName} (${sp.split.sharePercent}%)` : ''} – ${f.detail}`,
        round(sp.amount, 2),
      ]);
    }
  }
  summary.push(['TOTAL GERAL DO DÉBITO', round(result.grandTotalExecutado, 2)]);
  if (opts.showFeeHighlight && result.highlightResults.length > 0) {
    summary.push(['REPARTIÇÃO DO CRÉDITO DO EXEQUENTE – DESTAQUE DE HONORÁRIOS CONTRATUAIS (ART. 22, § 4º, LEI 8.906/1994)']);
    summary.push(['Crédito do exequente (saldo líquido + multas)', round(result.creditorCredit, 2)]);
    for (const hr of result.highlightResults) {
      const h = hr.highlight;
      const who = opts.showParties && h.holderName ? ` – ${h.holderName}` : '';
      const doc = opts.showParties && opts.showPartyDocuments && h.holderDocument ? ` (CPF/CNPJ ${h.holderDocument})` : '';
      summary.push([`(−) Destaque de honorários contratuais${who}${doc} – ${hr.detail}; base ${formatBRL(hr.baseAmount)}`, round(-hr.amount, 2)]);
    }
    summary.push(['VALOR LÍQUIDO AO EXEQUENTE', round(result.creditorNet, 2)]);
  }

  const criteria: Row[] = [['Regime', 'Faixa', 'Período', 'Correção monetária', 'Juros', 'Regras']];
  if (opts.showRegimeDetails) {
    for (const reg of usedRegimes(state)) {
      reg.periods.forEach((p, i) => {
        criteria.push([
          reg.name,
          p.label || `Faixa ${i + 1}`,
          periodRange(p),
          describeCorrection(p, ctx),
          describeInterest(p, ctx),
          i === 0 ? describeRegimeRules(reg) + (reg.description ? ` · ${reg.description}` : '') : '',
        ]);
      });
    }
    for (const cs of state.customSeries) {
      criteria.push(['Série personalizada', cs.name, '', cs.description, '', '']);
    }
    for (const n of result.notes) {
      criteria.push(['Teto pela SELIC', '', '', '', '', n]);
    }
    const pm = describePaymentMethod(state);
    if (pm) criteria.push(['Dedução dos pagamentos parciais', '', '', '', '', pm]);
  }

  const audit: Row[] = [['Parcela', 'Competência', 'Faixa', 'Índice', 'Var. mês (%)', 'Fator acumulado', 'Saldo corrigido', 'Juros', 'Taxa juros (%)', 'Juros no mês']];
  if (opts.showMonthlyAudit) {
    for (const pr of result.parcelResults) {
      for (const m of pr.months) {
        audit.push([
          `${formatDateBR(pr.parcel.date)} – ${pr.parcel.description}`,
          formatYMBR(m.month),
          m.periodLabel,
          seriesLabel(m.correctionIndex, ctx) + (m.missingIndexWarning ? ' *' : ''),
          round(m.correctionRate, 6),
          round(m.correctionFactor, 8),
          round(m.correctedBalance, 2),
          m.interestType === 'NONE' ? '' : seriesLabel(m.interestType, ctx),
          round(m.interestRate + m.compensatoryRate, 6),
          round(m.interestAccruedMonth, 2),
        ]);
      }
    }
  }
  const imputation: Row[] = [];
  if (result.imputation.length > 0) {
    imputation.push([
      'Data',
      'Pagamento',
      'Valor pago',
      'Capital vencido',
      'Juros vencidos',
      'Imputado em juros',
      'Imputado em capital',
      'Excedente (crédito do devedor)',
      'Capital após',
      'Juros após',
    ]);
    for (const r of result.imputation) {
      imputation.push([
        formatDateBR(r.date),
        r.description,
        round(r.amount, 2),
        round(r.dueCapital, 2),
        round(r.dueInterest, 2),
        round(r.toInterest, 2),
        round(r.toCapital, 2),
        round(r.excess, 2),
        round(r.capitalAfter, 2),
        round(r.interestAfter, 2),
      ]);
    }
  }
  return { header, parcels, summary, criteria, audit, imputation };
}

function round(n: number, d: number): number {
  const f = Math.pow(10, d);
  return Math.round((Number.isFinite(n) ? n : 0) * f) / f;
}

function csvCell(v: string | number | null): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(v).replace('.', ',');
  return /[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function exportCSV(state: CalculationState, result: CalculationResult, db: IndicesDatabase | null) {
  const s = buildExportRows(state, result, db);
  const blocks: Row[][] = [s.header];
  if (s.criteria.length > 1) blocks.push([[]], [['CRITÉRIOS DE ATUALIZAÇÃO']], s.criteria);
  blocks.push([[]], [['RESUMO CONSOLIDADO']], s.summary, [[]], [['DEMONSTRAÇÃO – PARCELAS']], s.parcels);
  if (s.imputation.length > 1) blocks.push([[]], [['IMPUTAÇÃO DOS PAGAMENTOS (ARTS. 354 E 355 DO CC)']], s.imputation);
  if (s.audit.length > 1) blocks.push([[]], [['AUDITORIA MÊS A MÊS']], s.audit);
  const csv = '﻿' + blocks.flat().map((r) => r.map(csvCell).join(';')).join('\n');
  downloadFile(`${exportSlug(state, state.exportOptions)}.csv`, csv, 'text/csv;charset=utf-8;');
}

export async function exportXLSX(state: CalculationState, result: CalculationResult, db: IndicesDatabase | null) {
  const XLSX = await import('xlsx');
  const s = buildExportRows(state, result, db);
  const wb = XLSX.utils.book_new();
  // Propriedades do arquivo sem autoria
  wb.Props = { Title: 'Demonstrativo de cálculo', Author: '', Company: '' };

  const money = '#,##0.00';
  const addSheet = (name: string, rows: Row[], widths: number[], moneyCols: number[] = [], startRow = 1) => {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = widths.map((w) => ({ wch: w }));
    for (let r = startRow; r < rows.length; r++) {
      for (const c of moneyCols) {
        const ref = XLSX.utils.encode_cell({ r, c });
        if (ws[ref] && typeof ws[ref].v === 'number') ws[ref].z = money;
      }
    }
    XLSX.utils.book_append_sheet(wb, ws, name);
  };

  // Mesma ordem do demonstrativo: dados do processo → critérios → resumo; a demonstração vem nas abas seguintes
  const resumo: Row[] = [...s.header];
  if (s.criteria.length > 1) resumo.push([], ['CRITÉRIOS DE ATUALIZAÇÃO'], ...s.criteria);
  resumo.push([], ['RESUMO CONSOLIDADO'], ...s.summary);
  addSheet('Resumo', resumo, [52, 30, 26, 44, 40, 60], [1], s.header.length + 1);
  addSheet('Parcelas', s.parcels, [12, 22, 36, 30, 12, 8, 16, 16, 12, 16, 10, 16, 16], [6, 7, 9, 11, 12]);
  if (s.imputation.length > 1)
    addSheet('Imputação', s.imputation, [12, 30, 14, 16, 16, 16, 16, 18, 16, 16], [2, 3, 4, 5, 6, 7, 8, 9]);
  if (s.audit.length > 1) addSheet('Auditoria', s.audit, [40, 11, 26, 24, 12, 14, 16, 22, 12, 14], [6, 9]);
  XLSX.writeFile(wb, `${exportSlug(state, state.exportOptions)}.xlsx`, { compression: true });
}
