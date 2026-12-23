import type {
  CalculationState,
  ExportOptions,
  FazendaPublicaInfo,
  ParcelCategory,
  RegimePeriod,
  ReportSectionId,
  ResponsibleInfo,
  UpdateRegime,
} from '../types/calculator';
import { PRESET_REGIMES, cloneRegime } from './presets';
import { todayISO } from '../utils/format';
import { generateCalcId, normalizeCalcId } from '../utils/cloudCalc';

export const SCHEMA_VERSION = 2;
const PROFILE_KEY = 'calc_jur_responsavel_padrao';

export const DEFAULT_FAZENDA_PUBLICA: FazendaPublicaInfo = {
  enabled: false,
  naturezaVerba: 'REMUNERATORIA',
  alimentar: true,
  recolhimentoIR: true,
  tributacaoRRA: true,
  rraMesesModo: 'AUTO',
  rraApenasAnosAnteriores: false,
  rraMesesManual: 0,
};

export const DEFAULT_SECTION_ORDER: ReportSectionId[] = [
  'GENERAL',
  'CRITERIA',
  'SUMMARY',
  'DEMONSTRATION',
];

export const REPORT_SECTION_META: Record<ReportSectionId, { label: string; hint: string }> = {
  GENERAL: {
    label: 'Dados gerais',
    hint: 'Processo, juízo, partes, data-base, marcos e observações',
  },
  CRITERIA: {
    label: 'Critérios de atualização',
    hint: 'Regimes de correção e juros, faixas temporais e regras de apuração',
  },
  SUMMARY: {
    label: 'Resumo',
    hint: 'Quadro consolidado da conta, total geral e destaque de honorários',
  },
  DEMONSTRATION: {
    label: 'Demonstração',
    hint: 'Quadro analítico de parcelas, imputação, multas e honorários',
  },
};

export function normalizeSectionOrder(raw: unknown): ReportSectionId[] {
  const valid = new Set<ReportSectionId>(DEFAULT_SECTION_ORDER);
  const seen = new Set<ReportSectionId>();
  const out: ReportSectionId[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (
        typeof item === 'string' &&
        valid.has(item as ReportSectionId) &&
        !seen.has(item as ReportSectionId)
      ) {
        seen.add(item as ReportSectionId);
        out.push(item as ReportSectionId);
      }
    }
  }
  for (const id of DEFAULT_SECTION_ORDER) {
    if (!seen.has(id)) out.push(id);
  }
  return out;
}

export const EMPTY_RESPONSIBLE: ResponsibleInfo = {
  name: '',
  qualification: '',
  registration: '',
  organization: '',
  email: '',
  phone: '',
  city: '',
};

export const EXPORT_PRESETS: Record<'COMPLETO' | 'SEM_RESPONSAVEL' | 'ANONIMO', ExportOptions> = {
  COMPLETO: {
    showResponsible: true,
    showResponsibleRegistration: true,
    showResponsibleOrganization: true,
    showResponsibleContact: true,
    showSignatureBlock: true,
    showTitle: true,
    showProcessData: true,
    showParties: true,
    showPartyDocuments: true,
    showNotes: true,
    showRegimeDetails: true,
    showMonthlyAudit: false,
    showSourcesFooter: true,
    showGeneratedAt: true,
    showCalcId: true,
    showFeeHighlight: true,
    showFazendaPublica: true,
    headerText: '',
    sectionOrder: [...DEFAULT_SECTION_ORDER],
  },
  SEM_RESPONSAVEL: {
    showResponsible: false,
    showResponsibleRegistration: false,
    showResponsibleOrganization: false,
    showResponsibleContact: false,
    showSignatureBlock: false,
    showTitle: true,
    showProcessData: true,
    showParties: true,
    showPartyDocuments: true,
    showNotes: true,
    showRegimeDetails: true,
    showMonthlyAudit: false,
    showSourcesFooter: true,
    showGeneratedAt: true,
    showCalcId: true,
    showFeeHighlight: true,
    showFazendaPublica: true,
    headerText: '',
    sectionOrder: [...DEFAULT_SECTION_ORDER],
  },
  ANONIMO: {
    showResponsible: false,
    showResponsibleRegistration: false,
    showResponsibleOrganization: false,
    showResponsibleContact: false,
    showSignatureBlock: false,
    showTitle: false,
    showProcessData: false,
    showParties: false,
    showPartyDocuments: false,
    showNotes: false,
    showRegimeDetails: true,
    showMonthlyAudit: false,
    showSourcesFooter: true,
    showGeneratedAt: false,
    // O identificador abre a cópia integral (com responsável e partes): fora do modo anônimo
    showCalcId: false,
    showFeeHighlight: true,
    showFazendaPublica: true,
    headerText: '',
    sectionOrder: [...DEFAULT_SECTION_ORDER],
  },
};

export function loadResponsibleProfile(): ResponsibleInfo | null {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    return { ...EMPTY_RESPONSIBLE, ...JSON.parse(raw) };
  } catch {
    return null;
  }
}

export function saveResponsibleProfile(info: ResponsibleInfo | null) {
  try {
    if (info) localStorage.setItem(PROFILE_KEY, JSON.stringify(info));
    else localStorage.removeItem(PROFILE_KEY);
  } catch {
    // armazenamento indisponível
  }
}

export function createInitialState(): CalculationState {
  const civelRegime = cloneRegime(PRESET_REGIMES[0], 'reg-civel-padrao');
  const custasRegime = cloneRegime(
    PRESET_REGIMES.find((p) => p.id === 'preset-somente-correcao-inpc')!,
    'reg-custas-inpc'
  );
  return {
    schemaVersion: SCHEMA_VERSION,
    id: `calc-${Date.now()}`,
    title: 'Novo Cálculo Jurídico',
    updatedAt: new Date().toISOString(),
    caseInfo: {
      processNumber: '',
      court: '',
      phase: 'Cumprimento de Sentença',
      baseDate: todayISO(),
      filingDate: '',
      citationDate: '',
      judgmentDate: '',
      finalityDate: '',
      caseValue: 0,
      caseValueDate: '',
      notes: '',
      parties: [
        { id: 'party-1', name: '', document: '', role: 'EXEQUENTE' },
        { id: 'party-2', name: '', document: '', role: 'EXECUTADO' },
      ],
    },
    regimes: [civelRegime, custasRegime],
    defaultRegimeId: civelRegime.id,
    parcels: [],
    fines: [
      {
        id: 'fine-523',
        name: 'Multa do art. 523, § 1º, do CPC (10%)',
        type: 'ART_523_CPC',
        enabled: false,
        rateOrAmount: 10,
        base: 'CONDENACAO_LIQUIDA',
      },
    ],
    fees: [
      {
        id: 'fee-conhecimento',
        name: 'Honorários sucumbenciais – fase de conhecimento (10%)',
        enabled: true,
        mode: 'PERCENTAGE',
        rateOrAmount: 10,
        base: 'CONDENACAO_TOTAL',
        splits: [{ id: 'sp-1', partyName: 'Executado', role: 'EXECUTADO', sharePercent: 100 }],
      },
    ],
    customSeries: [],
    responsible: loadResponsibleProfile() || { ...EMPTY_RESPONSIBLE },
    exportOptions: { ...EXPORT_PRESETS.COMPLETO, sectionOrder: [...DEFAULT_SECTION_ORDER] },
    convertHistoricalCurrency: true,
    paymentMethod: 'PARALLEL',
    feeHighlights: [],
    fazendaPublica: { ...DEFAULT_FAZENDA_PUBLICA },
    calcId: generateCalcId(),
  };
}

export function normalizeFazendaPublica(raw: unknown): FazendaPublicaInfo {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_FAZENDA_PUBLICA };
  const f = raw as Partial<FazendaPublicaInfo>;
  const recolhimentoIR = f.recolhimentoIR !== undefined ? !!f.recolhimentoIR : DEFAULT_FAZENDA_PUBLICA.recolhimentoIR;
  const tributacaoRRA = recolhimentoIR
    ? f.tributacaoRRA !== undefined
      ? !!f.tributacaoRRA
      : DEFAULT_FAZENDA_PUBLICA.tributacaoRRA
    : false;
  return {
    enabled: !!f.enabled,
    naturezaVerba: f.naturezaVerba === 'INDENIZATORIA' ? 'INDENIZATORIA' : 'REMUNERATORIA',
    alimentar: f.alimentar !== undefined ? !!f.alimentar : DEFAULT_FAZENDA_PUBLICA.alimentar,
    recolhimentoIR,
    tributacaoRRA,
    rraMesesModo: f.rraMesesModo === 'MANUAL' ? 'MANUAL' : 'AUTO',
    rraApenasAnosAnteriores: !!f.rraApenasAnosAnteriores,
    rraMesesManual: Math.max(0, Number(f.rraMesesManual) || 0),
  };
}

function normalizePeriod(p: Partial<RegimePeriod>, idx: number): RegimePeriod {
  return {
    id: p.id || `per-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    label: p.label ?? '',
    startDate: p.startDate ?? '',
    endDate: p.endDate ?? '',
    correctionIndex: p.correctionIndex || 'NONE',
    fixedCorrectionRate: p.fixedCorrectionRate ?? 0,
    fixedCorrectionUnit: p.fixedCorrectionUnit ?? 'MONTHLY',
    ignoreDeflation: !!p.ignoreDeflation,
    interestType: p.interestType || 'NONE',
    fixedInterestRate: Number(p.fixedInterestRate) || 0,
    interestPercentOfSeries: p.interestPercentOfSeries ?? 100,
    interestCapitalization: p.interestCapitalization === 'COMPOUND' ? 'COMPOUND' : 'SIMPLE',
    compensatoryRateMonthly: Number(p.compensatoryRateMonthly) || 0,
    selicAccumulation: p.selicAccumulation === 'COMPOUND' ? 'COMPOUND' : 'SIMPLE',
    selicBase: p.selicBase === 'CONSOLIDATED' ? 'CONSOLIDATED' : 'PRINCIPAL',
    capBySelic: p.capBySelic === true,
    // Sem valor padrão: um cálculo salvo sem este campo deve reabrir com o mesmo resultado
    ...(p.capSelicBase === 'PRINCIPAL' || p.capSelicBase === 'CONSOLIDATED' ? { capSelicBase: p.capSelicBase } : {}),
    preInterestCorrection: p.preInterestCorrection ?? '',
  };
}

function normalizeRegime(r: Partial<UpdateRegime>, idx: number): UpdateRegime {
  const periods = Array.isArray(r.periods) && r.periods.length > 0 ? r.periods : [{}];
  return {
    id: r.id || `reg-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    name: r.name || `Regime ${idx + 1}`,
    description: r.description || '',
    proRataMode: r.proRataMode === 'PRO_RATA_DIE' ? 'PRO_RATA_DIE' : 'FULL_MONTH',
    includeStartMonth: r.includeStartMonth ?? true,
    includeEndMonth: r.includeEndMonth ?? false,
    defaultInterestStart: r.defaultInterestStart || 'PARCEL_DATE',
    customInterestDate: r.customInterestDate || '',
    periods: periods.map((p, i) => normalizePeriod(p, i)),
  };
}

const PARCEL_CATEGORIES: ParcelCategory[] = [
  'PRINCIPAL',
  'DANO_MATERIAL',
  'DANO_MORAL',
  'ALUGUEL_PENSAO',
  'CUSTAS_RESSARCIMENTO',
  'ABATIMENTO',
];

const newId = (prefix: string, i: number) => `${prefix}-${i}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * Normaliza um estado vindo do localStorage, de um .json ou de um Gist (inclusive de versões
 * antigas), preenchendo campos ausentes. Lança erro se o objeto não for um cálculo.
 */
export function normalizeState(raw: unknown): CalculationState {
  if (!raw || typeof raw !== 'object') throw new Error('Arquivo de cálculo inválido.');
  const s = raw as Partial<CalculationState>;
  if (!s.caseInfo || typeof s.caseInfo !== 'object') {
    throw new Error('Arquivo de cálculo inválido (sem dados do processo).');
  }
  const base = createInitialState();
  const regimes =
    Array.isArray(s.regimes) && s.regimes.length > 0
      ? s.regimes.map((r, i) => normalizeRegime(r, i))
      : base.regimes;
  const defaultRegimeId = regimes.some((r) => r.id === s.defaultRegimeId)
    ? (s.defaultRegimeId as string)
    : regimes[0].id;

  return {
    schemaVersion: SCHEMA_VERSION,
    id: s.id || base.id,
    title: s.title ?? base.title,
    updatedAt: s.updatedAt || base.updatedAt,
    caseInfo: {
      ...base.caseInfo,
      ...s.caseInfo,
      caseValue: Math.abs(Number(s.caseInfo.caseValue) || 0),
      parties: Array.isArray(s.caseInfo.parties)
        ? s.caseInfo.parties
            .filter((p) => p && typeof p === 'object')
            .map((p, i) => ({
              id: p.id || newId('party', i),
              name: String(p.name ?? ''),
              document: String(p.document ?? ''),
              role: p.role === 'EXECUTADO' ? ('EXECUTADO' as const) : ('EXEQUENTE' as const),
            }))
        : base.caseInfo.parties,
    },
    regimes,
    defaultRegimeId,
    parcels: Array.isArray(s.parcels)
      ? s.parcels.filter((p) => p && typeof p === 'object').map((p, i) => ({
          ...p,
          id: p.id || newId('p', i),
          description: String(p.description ?? ''),
          date: typeof p.date === 'string' ? p.date : '',
          category: PARCEL_CATEGORIES.includes(p.category) ? p.category : ('PRINCIPAL' as const),
          amount: Math.abs(Number(p.amount) || 0),
          regimeId: p.regimeId || defaultRegimeId,
        }))
      : [],
    fines: Array.isArray(s.fines)
      ? s.fines
          .filter((f) => f && typeof f === 'object')
          .map((f, i) => ({ ...f, id: f.id || newId('fine', i), rateOrAmount: Number(f.rateOrAmount) || 0 }))
      : [],
    fees: Array.isArray(s.fees)
      ? s.fees
          .filter((f) => f && typeof f === 'object')
          .map((f, i) => ({
            ...f,
            id: f.id || newId('fee', i),
            rateOrAmount: Number(f.rateOrAmount) || 0,
            splits: Array.isArray(f.splits) ? f.splits.filter((x) => x && typeof x === 'object') : [],
          }))
      : [],
    customSeries: Array.isArray(s.customSeries)
      ? s.customSeries.map((c, i) => ({
          id: c.id || `cs-${i}-${Math.random().toString(36).slice(2, 6)}`,
          name: c.name || `Série ${i + 1}`,
          description: c.description || '',
          values: c.values && typeof c.values === 'object' ? c.values : {},
        }))
      : [],
    responsible: { ...EMPTY_RESPONSIBLE, ...(s.responsible || {}) },
    exportOptions: {
      ...EXPORT_PRESETS.COMPLETO,
      ...(s.exportOptions || {}),
      sectionOrder: normalizeSectionOrder(s.exportOptions?.sectionOrder),
    },
    convertHistoricalCurrency: s.convertHistoricalCurrency ?? true,
    paymentMethod: s.paymentMethod === 'ART_354' ? 'ART_354' : 'PARALLEL',
    feeHighlights: Array.isArray(s.feeHighlights)
      ? s.feeHighlights
          .filter((h) => h && typeof h === 'object')
          .map((h, i) => ({
            id: h.id || `dest-${i}-${Math.random().toString(36).slice(2, 6)}`,
            enabled: h.enabled !== false,
            holderName: h.holderName || '',
            holderDocument: h.holderDocument || '',
            percent: Number(h.percent) || 0,
            scope: h.scope === 'SELECTED' ? ('SELECTED' as const) : ('ALL' as const),
            parcelIds: Array.isArray(h.parcelIds) ? h.parcelIds : [],
            fineIds: Array.isArray(h.fineIds) ? h.fineIds : [],
          }))
      : [],
    fazendaPublica: normalizeFazendaPublica(s.fazendaPublica),
    calcId: normalizeCalcId(s.calcId || '') || base.calcId,
    cloudSavedAt: typeof s.cloudSavedAt === 'string' ? s.cloudSavedAt : undefined,
    cloudSavedHash: typeof s.cloudSavedHash === 'string' ? s.cloudSavedHash : undefined,
    basedOn:
      s.basedOn && typeof s.basedOn === 'object' && normalizeCalcId(s.basedOn.id || '')
        ? { id: normalizeCalcId(s.basedOn.id)!, savedAt: typeof s.basedOn.savedAt === 'string' ? s.basedOn.savedAt : undefined }
        : undefined,
  };
}

/**
 * Cópia de um cálculo aberto pelo identificador: novo identificador, ainda não salva, com referência
 * à origem. O original na nuvem não é alterado por nada que se faça na cópia.
 */
export function copyFromCloud(raw: unknown, sourceId: string): CalculationState {
  const loaded = normalizeState(raw);
  return {
    ...loaded,
    calcId: generateCalcId(),
    basedOn: { id: sourceId, savedAt: loaded.cloudSavedAt },
    cloudSavedAt: undefined,
    cloudSavedHash: undefined,
  };
}

/** Mesmo conteúdo, novo identificador (cópia independente, ainda não salva na nuvem). */
export function duplicateWithNewId(state: CalculationState): CalculationState {
  return {
    ...state,
    calcId: generateCalcId(),
    basedOn: state.cloudSavedAt ? { id: state.calcId, savedAt: state.cloudSavedAt } : state.basedOn,
    cloudSavedAt: undefined,
    cloudSavedHash: undefined,
  };
}

/** Rótulo do rateio de honorários quando o nome das partes não deve aparecer */
export const SPLIT_ROLE_LABELS: Record<string, string> = {
  EXECUTADO: 'Executado',
  EXEQUENTE: 'Exequente',
  TERCEIRO: 'Terceiro',
};

/** Cópia do estado sem dados identificadores, para exportar o .json a terceiros. */
export function stripIdentity(
  state: CalculationState,
  opts: { responsible: boolean; parties: boolean; process: boolean }
): CalculationState {
  const next: CalculationState = JSON.parse(JSON.stringify(state));
  // Cópia depurada não leva o identificador, que abriria a versão integral salva na nuvem
  if (opts.responsible || opts.parties || opts.process) {
    next.calcId = '';
    delete next.basedOn;
    delete next.cloudSavedAt;
    delete next.cloudSavedHash;
  }
  if (opts.responsible) next.responsible = { ...EMPTY_RESPONSIBLE };
  if (opts.parties) {
    next.caseInfo.parties = next.caseInfo.parties.map((p) => ({ ...p, name: '', document: '' }));
    next.feeHighlights = (next.feeHighlights || []).map((h) => ({ ...h, holderName: '', holderDocument: '' }));
    next.fees = next.fees.map((f) => ({ ...f, splits: f.splits.map((s) => ({ ...s, partyName: SPLIT_ROLE_LABELS[s.role] || '' })) }));
  }
  if (opts.process) {
    next.caseInfo.processNumber = '';
    next.caseInfo.court = '';
    next.caseInfo.notes = '';
    next.title = 'Cálculo';
  }
  return next;
}
