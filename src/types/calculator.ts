/**
 * Chave de série oficial presente em public/data/indices.json (ex.: IPCA, INPC, IGPM, SELIC,
 * TAXA_LEGAL, POUPANCA...). O catálogo é dinâmico: novas séries do coletor aparecem sem
 * alteração de código.
 */
export type IndexKey = string;

/**
 * Índice de correção de uma faixa:
 *  - 'NONE'            sem correção
 *  - 'FIXED'           taxa fixa informada pelo usuário (% a.m. ou % a.a.)
 *  - '<CHAVE OFICIAL>' qualquer série da base (IPCA, INPC, IGPM, TR, SELIC...)
 *  - 'custom:<id>'     série personalizada criada pelo usuário
 * 'SELIC' é tratada como SELIC englobada (correção + juros).
 */
export type CorrectionIndex = string;

/**
 * Juros de uma faixa:
 *  - 'NONE' | 'FIXED_MONTHLY' | 'FIXED_ANNUAL'
 *  - 'SELIC' (englobada, sem cumulação)
 *  - '<CHAVE OFICIAL>' (TAXA_LEGAL, POUPANCA, CDI...) ou 'custom:<id>'
 */
export type InterestType = string;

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
  group?: string;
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

/** Série de taxas mensais (%) definida pelo usuário para o caso concreto. */
export interface CustomSeries {
  id: string;
  name: string;
  description: string;
  /** Competência YYYY-MM → variação/taxa do mês em % */
  values: Record<string, number>;
}

export interface RegimePeriod {
  id: string;
  label: string;
  /** Data inicial da faixa (YYYY-MM-DD) ou vazio para início aberto */
  startDate: string;
  /** Data final da faixa (YYYY-MM-DD) ou vazio para até a data-base */
  endDate: string;
  correctionIndex: CorrectionIndex;
  /** Taxa usada quando correctionIndex = 'FIXED' */
  fixedCorrectionRate?: number;
  fixedCorrectionUnit?: 'MONTHLY' | 'ANNUAL';
  /** Se true, índices negativos são substituídos por 0% no mês */
  ignoreDeflation: boolean;
  interestType: InterestType;
  /** Taxa fixa em % (usada se interestType for FIXED_MONTHLY ou FIXED_ANNUAL) */
  fixedInterestRate: number;
  /** Percentual da série de juros efetivamente aplicado (100 = integral; ex.: 70) */
  interestPercentOfSeries?: number;
  interestCapitalization: InterestCapitalization;
  /** Juros compensatórios opcionais (% a.m. simples) cumulados na faixa */
  compensatoryRateMonthly: number;
  /** SELIC: acumulação simples (soma mensal, praxe judicial) ou composta */
  selicAccumulation?: 'SIMPLE' | 'COMPOUND';
  /** SELIC: incide sobre o principal corrigido ou sobre o valor consolidado (principal + juros anteriores) */
  selicBase?: 'PRINCIPAL' | 'CONSOLIDATED';
  /**
   * SELIC: índice de correção aplicado antes do termo inicial dos juros.
   * Vazio = SELIC integral desde a data da parcela.
   */
  preInterestCorrection?: CorrectionIndex;
  /**
   * Teto pela SELIC (EC 136/2025): se a correção + os juros acumulados na faixa superarem
   * a SELIC acumulada no mesmo intervalo, aplica-se a SELIC (soma simples) em seu lugar.
   */
  capBySelic?: boolean;
  /**
   * Base da SELIC quando o teto se aplica: só o principal corrigido (Provimento CNJ 207/2025) ou o
   * principal somado aos juros anteriores, sem a SELIC já vencida (Resolução CJF 983/2026, art. 7º).
   * Ausente nos cálculos salvos antes desta opção, que mantêm a base da faixa anterior.
   */
  capSelicBase?: 'PRINCIPAL' | 'CONSOLIDATED';
}

export interface UpdateRegime {
  id: string;
  name: string;
  description: string;
  proRataMode: ProRataMode;
  /** Mês cheio: aplica o índice do mês da parcela (padrão true) */
  includeStartMonth?: boolean;
  /** Mês cheio: aplica o índice do mês da data-base (padrão false) */
  includeEndMonth?: boolean;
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
  /** Valor nominal positivo, na moeda da data (para ABATIMENTO, o motor subtrai automaticamente) */
  amount: number;
  regimeId: string;
  /** Sobrescreve o marco inicial de juros do regime, se preenchido */
  interestStartOverride?: InterestStartMode | '';
  customInterestDate?: string;
  includeInBase?: boolean;
}

export type FineType =
  | 'ART_523_CPC'
  | 'ART_81_MA_FE'
  | 'ART_774_ATO_ATENTATORIO'
  | 'ART_77_DIGNIDADE'
  | 'EMBARGOS_PROTELATORIOS'
  | 'AGRAVO_INTERNO'
  | 'CONTRATUAL'
  | 'ASTREINTES'
  | 'CUSTOM';

export type FineBase =
  | 'CONDENACAO_TOTAL'
  | 'CONDENACAO_LIQUIDA'
  | 'APENAS_PRINCIPAL_CORRIGIDO'
  | 'CONDENACAO_MAIS_CUSTAS'
  | 'VALOR_CAUSA'
  | 'VALOR_FIXO';

export interface ProceduralFine {
  id: string;
  name: string;
  type: FineType;
  enabled: boolean;
  rateOrAmount: number;
  days?: number;
  base: FineBase;
  updateFromDate?: string;
  regimeId?: string;
  /**
   * Base VALOR_CAUSA: índice de correção do valor da causa desde o ajuizamento.
   * '' = regime padrão do cálculo; 'NONE' = sem correção; chave de série oficial ou 'custom:<id>'.
   */
  caseValueCorrection?: string;
  /** Se true, o valor da multa soma-se à base dos honorários percentuais sobre a condenação */
  includeInFeeBase?: boolean;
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
  sharePercent: number;
  beneficiary?: string;
}

export interface AttorneyFee {
  id: string;
  name: string;
  enabled: boolean;
  mode: FeeMode;
  rateOrAmount: number;
  base: FeeBase;
  updateFromDate?: string;
  regimeId?: string;
  /** Base VALOR_CAUSA: índice de correção do valor da causa (mesma convenção das multas) */
  caseValueCorrection?: string;
  splits: FeeSplit[];
}

/**
 * Destaque de honorários contratuais (art. 22, § 4º, da Lei 8.906/1994): parte do crédito do
 * exequente paga diretamente ao advogado/escritório. Não altera o total do débito; só reparte o crédito.
 */
export interface FeeHighlight {
  id: string;
  enabled: boolean;
  /** Advogado ou sociedade de advogados titular da verba */
  holderName: string;
  /** CPF ou CNPJ do titular */
  holderDocument: string;
  percent: number;
  /** ALL = todas as verbas do crédito (padrão); SELECTED = só as verbas marcadas */
  scope: 'ALL' | 'SELECTED';
  /** Parcelas (inclusive abatimentos, que entram negativos) e multas que compõem a base no modo SELECTED */
  parcelIds: string[];
  fineIds: string[];
}

export interface FeeHighlightResult {
  highlight: FeeHighlight;
  baseAmount: number;
  amount: number;
  detail: string;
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
  baseDate: string;
  filingDate: string;
  citationDate: string;
  judgmentDate: string;
  finalityDate: string;
  caseValue: number;
  caseValueDate: string;
  notes: string;
  parties: Party[];
}

/** Responsável técnico pelo cálculo (advogado, contador, perito, assistente técnico...). */
export interface ResponsibleInfo {
  name: string;
  qualification: string;
  registration: string;
  organization: string;
  email: string;
  phone: string;
  city: string;
}

/** Blocos modulares do demonstrativo cuja ordem pode ser definida pelo usuário. */
export type ReportSectionId = 'GENERAL' | 'CRITERIA' | 'SUMMARY' | 'DEMONSTRATION';

/** Natureza jurídica da verba em execuções contra a Fazenda Pública. */
export type VerbaNature = 'REMUNERATORIA' | 'INDENIZATORIA';

/**
 * Informações fiscais e de RRA (Rendimentos Recebidos Acumuladamente – art. 12-A da Lei 7.713/1988)
 * para cálculos e requisições de pagamento (RPV / Precatório) contra a Fazenda Pública.
 */
export interface FazendaPublicaInfo {
  /** Opção ativada pelo usuário para incluir os dados no cálculo e no demonstrativo */
  enabled: boolean;
  /** a) Se a verba é remuneratória ou indenizatória */
  naturezaVerba: VerbaNature;
  /** b) Se a verba tem natureza alimentar (art. 100, § 1º, da CF) */
  alimentar: boolean;
  /** c) Se há recolhimento / incidência de Imposto de Renda */
  recolhimentoIR: boolean;
  /** d) Se está sujeito à tributação por RRA (art. 12-A da Lei 7.713/1988) */
  tributacaoRRA: boolean;
  /** e) Modo de apuração dos meses de RRA: automático pelas parcelas ou informado manualmente */
  rraMesesModo: 'AUTO' | 'MANUAL';
  /** No modo AUTO, considera apenas competências de anos-calendário anteriores à data-base */
  rraApenasAnosAnteriores?: boolean;
  /** Quantidade de meses informada manualmente quando rraMesesModo === 'MANUAL' */
  rraMesesManual: number;
}

export interface RraResult {
  /** Quantidade de meses apurada automaticamente a partir das parcelas elegíveis */
  autoMonths: number;
  /** Competências mensais distintas (YYYY-MM) */
  regularMonths: number;
  /** Competências de 13º salário / gratificação natalina / abono anual (1 por ano) */
  thirteenthMonths: number;
  /** Competências do ano-calendário da data-base (útil para filtro de anos anteriores) */
  currentYearMonths: number;
  /** Primeira competência considerada (YYYY-MM), se houver */
  firstMonth: string | null;
  /** Última competência considerada (YYYY-MM), se houver */
  lastMonth: string | null;
  /** Quantidade efetiva de meses (automática ou manual) */
  effectiveMonths: number;
  /** Resumo textual da apuração dos meses */
  detail: string;
}

/** O que sai no PDF / Excel / CSV baixado. Nada fora daqui é impresso. */
export interface ExportOptions {
  showResponsible: boolean;
  showResponsibleRegistration: boolean;
  showResponsibleOrganization: boolean;
  showResponsibleContact: boolean;
  showSignatureBlock: boolean;
  showTitle: boolean;
  showProcessData: boolean;
  showParties: boolean;
  showPartyDocuments: boolean;
  showNotes: boolean;
  showRegimeDetails: boolean;
  showMonthlyAudit: boolean;
  showSourcesFooter: boolean;
  showGeneratedAt: boolean;
  /** Destaque de honorários contratuais no resumo (titular conforme as opções de partes e documentos) */
  showFeeHighlight: boolean;
  /** Informações fiscais e de RRA para casos contra a Fazenda Pública (só sai se ativado no cálculo) */
  showFazendaPublica: boolean;
  /** Identificador do cálculo e link para reabri-lo (só sai se o cálculo estiver salvo na nuvem) */
  showCalcId: boolean;
  /** Texto livre de cabeçalho (ex.: "Cálculo apresentado pela parte exequente") */
  headerText: string;
  /** Ordem dos blocos principais do demonstrativo */
  sectionOrder: ReportSectionId[];
}

/**
 * Dedução dos pagamentos parciais:
 *  - PARALLEL: débito e pagamentos atualizados em paralelo até a data-base e subtraídos;
 *  - ART_354: imputação na data de cada pagamento, primeiro nos juros vencidos e depois no capital
 *    (arts. 354 e 355 do CC).
 */
export type PaymentMethod = 'PARALLEL' | 'ART_354';

/** Linha do demonstrativo de imputação de um pagamento (método ART_354). */
export interface ImputationRow {
  paymentId: string;
  date: string;
  description: string;
  amount: number;
  /** Débito vencido na data do pagamento */
  dueCapital: number;
  dueInterest: number;
  toInterest: number;
  toCapital: number;
  /** Valor pago acima do débito vencido (crédito do devedor) */
  excess: number;
  /** Saldo logo após o pagamento */
  capitalAfter: number;
  interestAfter: number;
}

export interface CalculationState {
  schemaVersion?: number;
  id: string;
  title: string;
  updatedAt: string;
  caseInfo: CaseInfo;
  regimes: UpdateRegime[];
  defaultRegimeId: string;
  parcels: Parcel[];
  fines: ProceduralFine[];
  fees: AttorneyFee[];
  customSeries: CustomSeries[];
  responsible: ResponsibleInfo;
  exportOptions: ExportOptions;
  /** Converte valores anteriores a 07/1994 da moeda da época para Real */
  convertHistoricalCurrency: boolean;
  /** Método de dedução dos abatimentos / pagamentos parciais */
  paymentMethod: PaymentMethod;
  /** Destaques de honorários contratuais */
  feeHighlights: FeeHighlight[];
  /** Informações fiscais e de RRA para casos contra a Fazenda Pública */
  fazendaPublica: FazendaPublicaInfo;
  /** Identificador para reabrir o cálculo (XXXX-XXXX-XXXX-XXXX); também é a chave da cópia cifrada */
  calcId: string;
  /** Cálculo salvo do qual este foi copiado (abertura por identificador ou nova versão) */
  basedOn?: { id: string; savedAt?: string };
  /** Último salvamento na nuvem (ISO) e impressão digital do conteúdo salvo */
  cloudSavedAt?: string;
  cloudSavedHash?: string;
}

export interface MonthDetail {
  month: string;
  periodLabel: string;
  correctionIndex: CorrectionIndex;
  correctionRate: number;
  correctionFactor: number;
  interestType: InterestType;
  interestRate: number;
  compensatoryRate: number;
  correctedBalance: number;
  interestAccruedMonth: number;
  weight: number;
  missingIndexWarning?: boolean;
}

export interface ParcelResult {
  parcel: Parcel;
  regimeName: string;
  effectiveInterestStart: string;
  /** Valor nominal, na moeda da data da parcela */
  originalAmount: number;
  /** Símbolo da moeda da data (R$, CR$, Cz$...) */
  originalCurrency: string;
  /** Valor nominal convertido para Real (sem correção) */
  amountInReais: number;
  correctionFactor: number;
  correctedAmount: number;
  correctionDelta: number;
  totalInterestRatePercent: number;
  interestAmount: number;
  compensatoryAmount: number;
  subtotal: number;
  signedSubtotal: number;
  months: MonthDetail[];
  warnings: string[];
  /** Notas de auditoria (comparação com o teto da SELIC etc.) */
  notes: string[];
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
  paymentMethod: PaymentMethod;
  /** Demonstrativo da imputação (só no método ART_354) */
  imputation: ImputationRow[];
  /** Saldo bruto (pode ser negativo quando abatimentos superam o débito) */
  saldoBruto: number;
  finesResults: FineResult[];
  totalFines: number;
  feesResults: FeeResult[];
  totalFeesExecutado: number;
  totalFeesExequente: number;
  grandTotalExecutado: number;
  /** Crédito do exequente (saldo líquido + multas), antes dos destaques */
  creditorCredit: number;
  highlightResults: FeeHighlightResult[];
  totalHighlights: number;
  /** Crédito do exequente após os destaques de honorários contratuais */
  creditorNet: number;
  /** Apuração de meses para RRA (Fazenda Pública) */
  rra: RraResult;
  warnings: string[];
  /** Notas de critério agregadas (ex.: aplicação do teto da SELIC) */
  notes: string[];
  /** Índice → competências sem valor publicado que entraram na conta como 0% */
  missingIndices: Record<string, string[]>;
}
