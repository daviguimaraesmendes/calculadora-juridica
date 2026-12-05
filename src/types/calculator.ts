export type IndexKey =
  | 'IPCA'
  | 'IPCA_E'
  | 'INPC'
  | 'IGPM'
  | 'IGPDI'
  | 'TR'
  | 'SELIC'
  | 'POUPANCA'
  | 'TAXA_LEGAL';

export type CorrectionIndex =
  | 'NONE'
  | 'IPCA'
  | 'IPCA_E'
  | 'INPC'
  | 'IGPM'
  | 'IGPDI'
  | 'TR'
  | 'SELIC';

export type InterestType =
  | 'NONE'
  | 'FIXED_MONTHLY'
  | 'FIXED_ANNUAL'
  | 'TAXA_LEGAL'
  | 'POUPANCA'
  | 'SELIC';

export type InterestCapitalization = 'SIMPLE' | 'COMPOUND';

export type InterestStartMode =
  | 'PARCEL_DATE'
  | 'CITACAO'
  | 'AJUIZAMENTO'
  | 'TRANSITO'
  | 'CUSTOM';

export type ProRataMode = 'FULL_MONTH' | 'PRO_RATA_DIE';

export interface IndexMeta {
  name: string;
  description: string;
  source: string;
  kind: 'correction' | 'interest' | 'selic';
  firstMonth: string | null;
  lastMonth: string | null;
  count: number;
}

export interface IndicesDatabase {
  updatedAt: string;
  meta: Record<IndexKey, IndexMeta>;
  series: Record<IndexKey, Record<string, number>>;
}

export interface RegimePeriod {
  id: string;
  label: string;
  /** Data inicial da faixa (YYYY-MM-DD) ou vazio para início aberto */
  startDate: string;
  /** Data final da faixa (YYYY-MM-DD) ou vazio para até a data-base */
  endDate: string;
  correctionIndex: CorrectionIndex;
  /** Se true, índices negativos são substituídos por 0% no mês */
  ignoreDeflation: boolean;
  interestType: InterestType;
  /** Taxa fixa em % (usada se interestType for FIXED_MONTHLY ou FIXED_ANNUAL) */
  fixedInterestRate: number;
  interestCapitalization: InterestCapitalization;
  /** Juros compensatórios opcionais (% a.m. simples) cumulados na faixa */
  compensatoryRateMonthly: number;
}

export interface UpdateRegime {
  id: string;
  name: string;
  description: string;
  proRataMode: ProRataMode;
  defaultInterestStart: InterestStartMode;
  customInterestDate: string;
  periods: RegimePeriod[];
}

export type ParcelCategory =
  | 'PRINCIPAL'
  | 'DANO_MORAL'
  | 'DANO_MATERIAL'
  | 'ALUGUEL_PENSAO'
  | 'CUSTAS_RESSARCIMENTO'
  | 'ABATIMENTO';

export interface Parcel {
  id: string;
  description: string;
  category: ParcelCategory;
  /** YYYY-MM-DD */
  date: string;
  /** Valor nominal positivo (para ABATIMENTO, o motor subtrai automaticamente) */
  amount: number;
  regimeId: string;
  /** Sobrescreve o marco inicial de juros do regime, se preenchido */
  interestStartOverride?: InterestStartMode | '';
  customInterestDate?: string;
  /** Se true, entra na base de cálculo de multas e honorários (padrão true para principal, configurável para custas) */
  includeInBase?: boolean;
}

export type FineType =
  | 'ART_523_CPC'
  | 'ART_81_MA_FE'
  | 'ART_774_ATO_ATENTATORIO'
  | 'CONTRATUAL'
  | 'ASTREINTES'
  | 'CUSTOM';

export type FineBase =
  | 'CONDENACAO_TOTAL'
  | 'CONDENACAO_LIQUIDA'
  | 'APENAS_PRINCIPAL_CORRIGIDO'
  | 'CONDENACAO_MAIS_CUSTAS'
  | 'VALOR_FIXO';

export interface ProceduralFine {
  id: string;
  name: string;
  type: FineType;
  enabled: boolean;
  /** Percentual (quando base != VALOR_FIXO) ou valor fixo/diário (quando VALOR_FIXO ou ASTREINTES) */
  rateOrAmount: number;
  /** Usado apenas em ASTREINTES (número de dias) */
  days?: number;
  base: FineBase;
  /** Se valor fixo, pode ser atualizado desde esta data usando o regime indicado */
  updateFromDate?: string;
  regimeId?: string;
}

export type FeeMode = 'PERCENTAGE' | 'FIXED';

export type FeeBase =
  | 'CONDENACAO_TOTAL'
  | 'CONDENACAO_LIQUIDA'
  | 'CONDENACAO_MAIS_CUSTAS'
  | 'CONDENACAO_MAIS_MULTAS'
  | 'APENAS_PRINCIPAL_CORRIGIDO'
  | 'VALOR_CAUSA';

export interface FeeSplit {
  id: string;
  partyName: string;
  role: 'EXECUTADO' | 'EXEQUENTE' | 'TERCEIRO';
  /** Percentual de responsabilidade / rateio (ex.: 100, 70, 30) */
  sharePercent: number;
  beneficiary?: string;
}

export interface AttorneyFee {
  id: string;
  name: string;
  enabled: boolean;
  mode: FeeMode;
  /** Percentual (%) quando PERCENTAGE, ou valor em R$ quando FIXED */
  rateOrAmount: number;
  base: FeeBase;
  /** Para valor fixo: atualizar desde esta data */
  updateFromDate?: string;
  regimeId?: string;
  /** Rateio entre partes / sucumbência recíproca (art. 85, § 14, CPC – sem compensação automática) */
  splits: FeeSplit[];
}

export interface Party {
  id: string;
  name: string;
  document: string;
  role: 'EXEQUENTE' | 'EXECUTADO';
}

export interface CaseInfo {
  processNumber: string;
  court: string;
  phase: string;
  baseDate: string; // YYYY-MM-DD (data final do cálculo)
  filingDate: string; // ajuizamento
  citationDate: string; // citação
  judgmentDate: string; // sentença
  finalityDate: string; // trânsito em julgado
  caseValue: number; // valor da causa (para honorários sobre valor da causa)
  caseValueDate: string;
  notes: string;
  parties: Party[];
}

export interface CalculationState {
  id: string;
  title: string;
  updatedAt: string;
  caseInfo: CaseInfo;
  regimes: UpdateRegime[];
  defaultRegimeId: string;
  parcels: Parcel[];
  fines: ProceduralFine[];
  fees: AttorneyFee[];
}

export interface MonthDetail {
  month: string; // YYYY-MM
  periodLabel: string;
  correctionIndex: CorrectionIndex;
  correctionRate: number; // % aplicado no mês
  correctionFactor: number; // acumulado até o mês
  interestType: InterestType;
  interestRate: number; // % aplicado no mês
  compensatoryRate: number; // % aplicado no mês
  correctedBalance: number;
  interestAccruedMonth: number;
  missingIndexWarning?: boolean;
}

export interface ParcelResult {
  parcel: Parcel;
  regimeName: string;
  effectiveInterestStart: string;
  originalAmount: number;
  correctionFactor: number;
  correctedAmount: number;
  correctionDelta: number;
  totalInterestRatePercent: number;
  interestAmount: number;
  compensatoryAmount: number;
  subtotal: number;
  signedSubtotal: number; // negativo para abatimento
  months: MonthDetail[];
  warnings: string[];
}

export interface FineResult {
  fine: ProceduralFine;
  baseAmount: number;
  amount: number;
  detail: string;
}

export interface FeeSplitResult {
  split: FeeSplit;
  amount: number;
}

export interface FeeResult {
  fee: AttorneyFee;
  baseAmount: number;
  totalAmount: number;
  detail: string;
  splits: FeeSplitResult[];
}

export interface CalculationResult {
  baseDate: string;
  parcelResults: ParcelResult[];
  principalOriginal: number;
  principalCorrected: number;
  principalInterest: number;
  principalTotal: number;
  custasOriginal: number;
  custasCorrected: number;
  custasInterest: number;
  custasTotal: number;
  abatimentosOriginal: number;
  abatimentosUpdated: number;
  condenacaoLiquida: number;
  finesResults: FineResult[];
  totalFines: number;
  feesResults: FeeResult[];
  totalFeesExecutado: number;
  totalFeesExequente: number;
  grandTotalExecutado: number;
  warnings: string[];
}
