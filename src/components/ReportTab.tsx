import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Download,
  EyeOff,
  FileSpreadsheet,
  GripVertical,
  Printer,
  RotateCcw,
  Settings2,
} from 'lucide-react';
import type {
  CalculationResult,
  CalculationState,
  ExportOptions,
  IndicesDatabase,
  ReportSectionId,
} from '../types/calculator';
import {
  formatBRL,
  formatDateBR,
  formatFactor,
  formatPercent,
  formatYMBR,
} from '../utils/format';
import { makeSeriesContext, seriesLabel } from '../engine/series';
import {
  CATEGORY_LABELS,
  describeCorrection,
  describeInterest,
  describeRegimeRules,
  describePaymentMethod,
  exportCSV,
  exportXLSX,
  periodRange,
  printableBasedOn,
  printableCalcId,
  splitName,
  usedRegimes,
} from '../engine/exporters';
import {
  DEFAULT_SECTION_ORDER,
  EXPORT_PRESETS,
  normalizeSectionOrder,
  REPORT_SECTION_META,
} from '../engine/state';
import { calcLink, contentHash } from '../utils/cloudCalc';
import { getSavedGitHubToken } from '../utils/gistSync';
import { formatRraMonths } from '../engine/calculator';

interface Props {
  state: CalculationState;
  result: CalculationResult;
  db: IndicesDatabase | null;
  onExportOptionsChange: (next: ExportOptions) => void;
  /** Salva a versão atual na nuvem (usado antes de exportar, para que o identificador corresponda) */
  onSaveCloud: () => Promise<unknown>;
}

const OPTION_LABELS: Array<[keyof ExportOptions, string, string?]> = [
  ['showResponsible', 'Identificação do responsável (nome e qualificação)'],
  ['showResponsibleRegistration', 'Registro profissional (OAB, CRC...)', 'showResponsible'],
  ['showResponsibleOrganization', 'Escritório / empresa / órgão', 'showResponsible'],
  ['showResponsibleContact', 'E-mail e telefone do responsável', 'showResponsible'],
  ['showSignatureBlock', 'Bloco de assinatura com local e data', 'showResponsible'],
  ['showTitle', 'Título interno do cálculo'],
  ['showProcessData', 'Número do processo, juízo e fase'],
  ['showParties', 'Nomes das partes'],
  ['showPartyDocuments', 'CPF / CNPJ das partes', 'showParties'],
  ['showNotes', 'Observações metodológicas'],
  ['showRegimeDetails', 'Critérios de correção e juros adotados'],
  ['showMonthlyAudit', 'Auditoria mês a mês de todas as parcelas'],
  ['showSourcesFooter', 'Rodapé com as fontes oficiais dos índices'],
  ['showGeneratedAt', 'Data de emissão do demonstrativo'],
  ['showFeeHighlight', 'Destaque de honorários contratuais no resumo (titular conforme as opções de partes)'],
  ['showFazendaPublica', 'Informações fiscais e de RRA – Fazenda Pública (quando ativadas)'],
  ['showCalcId', 'Identificador e link para reabrir o cálculo (abre a versão integral salva)'],
];

export const ReportTab: React.FC<Props> = ({ state, result, db, onExportOptionsChange, onSaveCloud }) => {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [showOptions, setShowOptions] = useState(true);
  const [busy, setBusy] = useState('');
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const opts = state.exportOptions;
  const sectionOrder = useMemo(() => normalizeSectionOrder(opts.sectionOrder), [opts.sectionOrder]);
  const isDefaultOrder = sectionOrder.every((id, i) => id === DEFAULT_SECTION_ORDER[i]);
  const ctx = useMemo(() => makeSeriesContext(db, state.customSeries), [db, state.customSeries]);
  const regimesUsed = useMemo(() => usedRegimes(state), [state]);
  const ci = state.caseInfo;
  const resp = state.responsible;

  const toggleExpand = (id: string) => {
    const next = new Set(expandedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpandedIds(next);
  };

  const setOpt = (key: keyof ExportOptions, value: boolean | string) =>
    onExportOptionsChange({ ...opts, [key]: value });

  const setOrder = (next: ReportSectionId[]) =>
    onExportOptionsChange({ ...opts, sectionOrder: normalizeSectionOrder(next) });

  const moveSection = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= sectionOrder.length) return;
    const next = [...sectionOrder];
    [next[idx], next[target]] = [next[target], next[idx]];
    setOrder(next);
  };

  const dropSection = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= sectionOrder.length || to >= sectionOrder.length) return;
    const next = [...sectionOrder];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setOrder(next);
  };

  const parties = (role: 'EXEQUENTE' | 'EXECUTADO') =>
    ci.parties
      .filter((p) => p.role === role && p.name)
      .map((p) => `${p.name}${opts.showPartyDocuments && p.document ? ` (${p.document})` : ''}`)
      .join('; ');

  const marcos = [
    ci.filingDate && `Ajuizamento: ${formatDateBR(ci.filingDate)}`,
    ci.citationDate && `Citação: ${formatDateBR(ci.citationDate)}`,
    ci.judgmentDate && `Sentença: ${formatDateBR(ci.judgmentDate)}`,
    ci.finalityDate && `Trânsito: ${formatDateBR(ci.finalityDate)}`,
  ].filter(Boolean);

  const showResp = opts.showResponsible && !!resp.name;
  const hasOldCurrency = result.parcelResults.some((p) => p.originalCurrency !== 'R$');
  const missingEntries = Object.entries(result.missingIndices);
  const today = new Date().toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });

  const showCriteria = opts.showRegimeDetails && regimesUsed.length > 0;
  const hasFinesFees = result.finesResults.length > 0 || result.feesResults.length > 0;
  const firstVisibleSection = sectionOrder.find(
    (id) => id !== 'CRITERIA' || showCriteria || missingEntries.length > 0
  );

  // Numeração acompanha dinamicamente a ordem escolhida pelo usuário
  const sec = useMemo(() => {
    let n = 0;
    const nums = { criteria: 0, summary: 0, parcels: 0, finesFees: 0 };
    for (const id of sectionOrder) {
      if (id === 'CRITERIA' && showCriteria) nums.criteria = ++n;
      else if (id === 'SUMMARY') nums.summary = ++n;
      else if (id === 'DEMONSTRATION') {
        nums.parcels = ++n;
        if (hasFinesFees) nums.finesFees = ++n;
      }
    }
    return nums;
  }, [sectionOrder, showCriteria, hasFinesFees]);

  // Estado mais recente (após o salvamento automático, o identificador já corresponde à versão salva)
  const latest = useRef({ state, result });
  latest.current = { state, result };
  const cloudDirty = !!state.cloudSavedAt && contentHash(state) !== state.cloudSavedHash;
  const shownId = printableCalcId(state);
  const originId = printableBasedOn(state);
  const [cloudErr, setCloudErr] = useState('');

  const run = async (label: string, fn: () => void | Promise<void>) => {
    // Sem a base de índices, os valores sairiam sem correção
    if (!db) {
      setCloudErr('Os índices oficiais ainda não foram carregados. Aguarde alguns segundos ou recarregue a página.');
      return;
    }
    setBusy(label);
    setCloudErr('');
    try {
      // Com o identificador marcado, salva antes de exportar para que ele abra exatamente esta versão
      if (opts.showCalcId && getSavedGitHubToken() && (!state.cloudSavedAt || cloudDirty)) {
        try {
          await onSaveCloud();
          await new Promise((r) => setTimeout(r, 80));
        } catch (e: any) {
          setCloudErr(`Não foi possível salvar na nuvem (${e.message}); o identificador não sairá no arquivo.`);
        }
      }
      await fn();
    } catch (e: any) {
      setCloudErr(`Falha ao gerar o arquivo (${e?.message || 'erro desconhecido'}). Tente de novo.`);
    } finally {
      setBusy('');
    }
  };

  const sections: Record<ReportSectionId, React.ReactNode> = {
    GENERAL: (
      <div className="card-tint report-header">
        {opts.headerText && <div className="report-header-text">{opts.headerText}</div>}
        <div className="report-kicker">Demonstrativo Discriminado e Atualizado do Débito</div>
        {shownId && (
          <div className="report-calc-id">
            <span>
              <strong>Identificador do cálculo:</strong>{' '}
              <span className="calc-id-code">{shownId}</span>
            </span>
            <span className="report-calc-reopen">
              Reabra em:{' '}
              <a
                href={calcLink(shownId)}
                target="_blank"
                rel="noopener noreferrer"
                className="report-calc-link"
              >
                {calcLink(shownId)}
              </a>
            </span>
          </div>
        )}
        {originId && (
          <div className="report-calc-id">
            <span>
              <strong>Elaborado a partir do cálculo:</strong>{' '}
              <a
                href={calcLink(originId)}
                target="_blank"
                rel="noopener noreferrer"
                className="calc-id-code report-calc-origin-link"
              >
                {originId}
              </a>
            </span>
          </div>
        )}
        {opts.showTitle && state.title && <h3 className="report-title">{state.title}</h3>}
        <div className="grid-3" style={{ fontSize: 12.5 }}>
          {opts.showProcessData && (
            <>
              <div><strong>Processo:</strong> {ci.processNumber || 'Não informado'}</div>
              <div><strong>Juízo:</strong> {ci.court || 'Não informado'}</div>
              <div><strong>Fase:</strong> {ci.phase || '–'}</div>
            </>
          )}
          {opts.showParties && (
            <>
              <div><strong>Exequente(s):</strong> {parties('EXEQUENTE') || '–'}</div>
              <div><strong>Executado(s):</strong> {parties('EXECUTADO') || '–'}</div>
            </>
          )}
          <div><strong>Data-base da atualização:</strong> {formatDateBR(ci.baseDate)}</div>
          {marcos.length > 0 && (
            <div style={{ gridColumn: '1 / -1' }}><strong>Marcos:</strong> {marcos.join(' · ')}</div>
          )}
          {showResp && !opts.showSignatureBlock && (
            <div style={{ gridColumn: '1 / -1' }}>
              <strong>Responsável pelo cálculo:</strong>{' '}
              {[resp.name, resp.qualification, opts.showResponsibleRegistration && resp.registration, opts.showResponsibleOrganization && resp.organization]
                .filter(Boolean)
                .join(' – ')}
            </div>
          )}
        </div>
        {state.fazendaPublica?.enabled && opts.showFazendaPublica && (
          <div className="report-fazenda-box">
            <div className="report-fazenda-title">
              Informações Fiscais e de RRA (Fazenda Pública)
            </div>
            <div className="grid-4" style={{ fontSize: 12.5 }}>
              <div>
                <strong>Natureza da verba:</strong>{' '}
                {state.fazendaPublica.naturezaVerba === 'INDENIZATORIA' ? 'Indenizatória' : 'Remuneratória'}
              </div>
              <div>
                <strong>Natureza alimentar:</strong>{' '}
                {state.fazendaPublica.alimentar ? 'Sim' : 'Não (crédito comum)'}
              </div>
              <div>
                <strong>Recolhimento de IR:</strong>{' '}
                {state.fazendaPublica.recolhimentoIR ? 'Sim' : 'Não'}
              </div>
              <div>
                <strong>Sujeito a RRA:</strong>{' '}
                {state.fazendaPublica.recolhimentoIR && state.fazendaPublica.tributacaoRRA ? 'Sim' : 'Não'}
              </div>
              {state.fazendaPublica.recolhimentoIR && state.fazendaPublica.tributacaoRRA && (
                <div style={{ gridColumn: '1 / -1' }}>
                  <strong>Quantidade de meses (RRA – art. 12-A da Lei nº 7.713/1988):</strong>{' '}
                  <strong>{formatRraMonths(result.rra.effectiveMonths)}</strong>
                  {result.rra.detail ? ` (${result.rra.detail})` : ''}
                </div>
              )}
            </div>
          </div>
        )}
        {opts.showNotes && ci.notes && (
          <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--dm-line)', fontSize: 12.5 }}>
            <strong>Notas metodológicas:</strong> {ci.notes}
          </div>
        )}
      </div>
    ),

    CRITERIA: (
      <>
        {showCriteria && (
          <div className="card report-criteria">
            <div className="card-title">{sec.criteria}. Critérios de Atualização Adotados</div>
            {regimesUsed.map((reg) => (
              <div key={reg.id} style={{ marginBottom: 12 }} className="avoid-break">
                <div style={{ fontWeight: 700, color: 'var(--dm-ink)', fontSize: 13 }}>{reg.name}</div>
                <div className="field-hint" style={{ marginBottom: 6 }}>
                  {describeRegimeRules(reg)}
                  {reg.description ? ` · ${reg.description}` : ''}
                </div>
                <table className="dm-table" style={{ fontSize: 12 }}>
                  <thead>
                    <tr>
                      <th>Faixa</th>
                      <th>Período</th>
                      <th>Correção monetária</th>
                      <th>Juros</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reg.periods.map((p, i) => (
                      <tr key={p.id}>
                        <td>{p.label || `Faixa ${i + 1}`}</td>
                        <td>{periodRange(p)}</td>
                        <td>{describeCorrection(p, ctx)}</td>
                        <td>{describeInterest(p, ctx)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
            {result.notes.length > 0 && (
              <div className="field-hint" style={{ marginBottom: 8 }}>
                <strong>Comparação com o teto da SELIC:</strong>
                {result.notes.map((n, i) => (
                  <div key={i}>{n}</div>
                ))}
              </div>
            )}
            {describePaymentMethod(state) && (
              <div className="field-hint" style={{ marginBottom: 8 }}>
                <strong>Dedução dos pagamentos parciais:</strong> {describePaymentMethod(state)}
              </div>
            )}
            {state.customSeries.length > 0 && (
              <div className="field-hint">
                Séries personalizadas:{' '}
                {state.customSeries.map((s) => `${s.name}${s.description ? ` (${s.description})` : ''}`).join('; ')}.
              </div>
            )}
          </div>
        )}

        {missingEntries.length > 0 && (
          <div className="card avoid-break">
            <div className="card-title">Observação sobre índices</div>
            <p style={{ fontSize: 12, margin: 0 }}>
              Competências sem índice publicado até a emissão foram consideradas com variação de 0%:{' '}
              {missingEntries
                .map(([label, months]) => `${label} (${months.slice(0, 6).map(formatYMBR).join(', ')}${months.length > 6 ? ` e mais ${months.length - 6}` : ''})`)
                .join('; ')}
              .
            </p>
          </div>
        )}
      </>
    ),

    SUMMARY: (
      <div className="card report-summary avoid-break">
        <div className="card-title">{sec.summary}. Resumo Consolidado da Conta</div>
        <div className="field-hint" style={{ marginTop: -4, marginBottom: 8 }}>
          Valores atualizados até {result.baseDate ? formatDateBR(result.baseDate) : '–'}
          {regimesUsed.length > 0 ? ` · ${regimesUsed.map((r) => r.name).join('; ')}` : ''}
        </div>
        <div className="table-wrap">
          <table className="dm-table">
            <tbody>
              <tr><td>Principal – valor histórico (em R$)</td><td className="num">{formatBRL(result.principalOriginal)}</td></tr>
              <tr><td>Principal – corrigido monetariamente</td><td className="num">{formatBRL(result.principalCorrected)}</td></tr>
              <tr><td>Juros moratórios / compensatórios sobre o principal</td><td className="num">{formatBRL(result.principalInterest)}</td></tr>
              {result.custasTotal > 0 && (
                <tr><td>Ressarcimentos / Custas processuais atualizadas</td><td className="num">{formatBRL(result.custasTotal)}</td></tr>
              )}
              {result.abatimentosUpdated > 0 && (
                <tr><td>{result.paymentMethod === 'ART_354'
                  ? '(−) Pagamentos parciais imputados na data (art. 354 do CC) – efeito na data-base'
                  : '(−) Abatimentos / Pagamentos parciais atualizados'}</td><td className="num">− {formatBRL(result.abatimentosUpdated)}</td></tr>
              )}
              <tr>
                <td><strong>Subtotal líquido da condenação</strong></td>
                <td className="num"><strong>{formatBRL(result.condenacaoLiquida)}</strong></td>
              </tr>
              {result.totalFines > 0 && (
                <tr><td>(+) Multas processuais / contratuais</td><td className="num">{formatBRL(result.totalFines)}</td></tr>
              )}
              {result.totalFeesExecutado > 0 && (
                <tr><td>(+) Honorários advocatícios a cargo do executado</td><td className="num">{formatBRL(result.totalFeesExecutado)}</td></tr>
              )}
              <tr style={{ background: 'var(--dm-paper-tint)' }}>
                <td style={{ fontSize: 15, fontWeight: 700, color: 'var(--dm-ink)' }}>TOTAL GERAL DO DÉBITO</td>
                <td className="num money" style={{ fontSize: 16 }}>{formatBRL(result.grandTotalExecutado)}</td>
              </tr>
              {result.totalFeesExequente > 0 && (
                <tr>
                  <td>Honorários a cargo do exequente (sucumbência recíproca – vedada compensação, art. 85, § 14, CPC)</td>
                  <td className="num money">{formatBRL(result.totalFeesExequente)}</td>
                </tr>
              )}
              {opts.showFeeHighlight && result.highlightResults.length > 0 && (
                <>
                  <tr>
                    <td colSpan={2} style={{ paddingTop: 14, fontWeight: 700, color: 'var(--dm-ink)' }}>
                      Repartição do crédito do exequente – destaque de honorários contratuais (art. 22, § 4º, da Lei 8.906/1994)
                    </td>
                  </tr>
                  <tr><td>Crédito do exequente (saldo líquido + multas)</td><td className="num">{formatBRL(result.creditorCredit)}</td></tr>
                  {result.highlightResults.map((hr) => (
                    <tr key={hr.highlight.id}>
                      <td>
                        (−) Destaque de honorários contratuais
                        {opts.showParties && hr.highlight.holderName ? ` – ${hr.highlight.holderName}` : ''}
                        {opts.showParties && opts.showPartyDocuments && hr.highlight.holderDocument
                          ? ` (CPF/CNPJ ${hr.highlight.holderDocument})`
                          : ''}
                        <div className="field-hint">{hr.detail}; base {formatBRL(hr.baseAmount)}</div>
                      </td>
                      <td className="num">− {formatBRL(hr.amount)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td><strong>Valor líquido ao exequente</strong></td>
                    <td className="num"><strong>{formatBRL(result.creditorNet)}</strong></td>
                  </tr>
                </>
              )}
              {result.saldoBruto < -0.005 && (
                <tr>
                  <td>Saldo credor em favor do executado (abatimentos superiores ao débito)</td>
                  <td className="num">{formatBRL(-result.saldoBruto)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    ),

    DEMONSTRATION: (
      <>
        <div
          className={`card report-demonstration${firstVisibleSection === 'DEMONSTRATION' ? ' is-first-block' : ''}`}
        >
          <div className="card-title">{sec.parcels}. Demonstração – Quadro Analítico de Parcelas e Ressarcimentos</div>
          {result.parcelResults.length === 0 ? (
            <p className="section-subtitle">Nenhuma parcela lançada.</p>
          ) : (
            <div className="table-wrap">
              <table className="dm-table">
                <thead>
                  <tr>
                    <th className="no-print" style={{ width: 28 }}></th>
                    <th>Data</th>
                    <th>Descrição</th>
                    <th>Regime / Juros desde</th>
                    <th className="num">Original</th>
                    <th className="num">Fator</th>
                    <th className="num">Corrigido</th>
                    <th className="num">Juros (%)</th>
                    <th className="num">Juros (R$)</th>
                    <th className="num">Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  {result.parcelResults.map((pr) => {
                    const isExp = expandedIds.has(pr.parcel.id);
                    const isAbat = pr.parcel.category === 'ABATIMENTO';
                    const showAudit = (isExp || opts.showMonthlyAudit) && pr.months.length > 0;
                    return (
                      <React.Fragment key={pr.parcel.id}>
                        <tr onClick={() => toggleExpand(pr.parcel.id)} style={{ cursor: 'pointer' }} className="avoid-break">
                          <td className="no-print">{isExp ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</td>
                          <td>{formatDateBR(pr.parcel.date)}</td>
                          <td>
                            <strong>{pr.parcel.description}</strong>
                            {pr.parcel.category !== 'PRINCIPAL' && (
                              <span className={`pill ${isAbat ? 'pill-negative' : ''}`} style={{ marginLeft: 6 }}>
                                {CATEGORY_LABELS[pr.parcel.category]}
                              </span>
                            )}
                            {isAbat && result.paymentMethod === 'ART_354' && pr.notes.length > 0 && (
                              <div className="field-hint" style={{ marginTop: 2 }}>{pr.notes[0]}</div>
                            )}
                          </td>
                          <td style={{ fontSize: 12, color: 'var(--dm-text-soft)' }}>
                            {pr.regimeName}
                            <br />
                            Juros desde: {formatDateBR(pr.effectiveInterestStart)}
                          </td>
                          <td className="num">
                            {pr.originalCurrency !== 'R$' ? (
                              <>
                                {pr.originalCurrency} {pr.originalAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                <div className="field-hint">= {formatBRL(pr.amountInReais)}</div>
                              </>
                            ) : (
                              formatBRL(pr.originalAmount)
                            )}
                          </td>
                          <td className="num">{formatFactor(pr.correctionFactor)}</td>
                          <td className="num">{formatBRL(pr.correctedAmount)}</td>
                          <td className="num">{formatPercent(pr.totalInterestRatePercent, 2)}</td>
                          <td className="num">{formatBRL(pr.interestAmount + pr.compensatoryAmount)}</td>
                          <td className={`num ${isAbat ? '' : 'money'}`}>
                            {isAbat ? `− ${formatBRL(pr.subtotal)}` : formatBRL(pr.subtotal)}
                          </td>
                        </tr>
                        {showAudit && (
                          <tr className={isExp ? '' : 'print-only-row'}>
                            <td colSpan={10} style={{ background: 'var(--dm-paper-tint)', padding: 14 }}>
                              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, color: 'var(--dm-ink)' }}>
                                Auditoria mês a mês – {pr.parcel.description} ({pr.months.length} competências)
                              </div>
                              <div className="table-wrap audit-wrap">
                                <table className="dm-table" style={{ fontSize: 11.5 }}>
                                  <thead>
                                    <tr>
                                      <th>Competência</th>
                                      <th>Faixa</th>
                                      <th>Índice</th>
                                      <th className="num">Var. Mês</th>
                                      <th className="num">Fator Acum.</th>
                                      <th className="num">Saldo Corrigido</th>
                                      <th>Juros</th>
                                      <th className="num">Taxa Juros</th>
                                      <th className="num">Juros no Mês</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {pr.months.map((m) => (
                                      <tr key={m.month}>
                                        <td>
                                          {formatYMBR(m.month)}
                                          {m.weight < 0.9999 && <span className="field-hint"> ({(m.weight * 100).toFixed(1)}%)</span>}
                                        </td>
                                        <td>{m.periodLabel}</td>
                                        <td>
                                          {seriesLabel(m.correctionIndex, ctx)}
                                          {m.missingIndexWarning && ' *'}
                                        </td>
                                        <td className="num">{formatPercent(m.correctionRate, 4)}</td>
                                        <td className="num">{formatFactor(m.correctionFactor)}</td>
                                        <td className="num">{formatBRL(m.correctedBalance)}</td>
                                        <td>{m.interestType === 'NONE' ? '–' : seriesLabel(m.interestType, ctx)}</td>
                                        <td className="num">{formatPercent(m.interestRate + m.compensatoryRate, 4)}</td>
                                        <td className="num">{formatBRL(m.interestAccruedMonth)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                              {pr.notes.length > 0 && (
                                <div className="field-hint" style={{ marginTop: 8 }}>
                                  {pr.notes.map((n, i) => (
                                    <div key={i}>{n}</div>
                                  ))}
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {hasOldCurrency && (
            <p className="field-hint">
              Valores anteriores a 01/07/1994 convertidos para Real pelas paridades oficiais (Cr$, Cz$,
              NCz$, CR$ → R$).
            </p>
          )}
        </div>

        {result.imputation.length > 0 && (
          <div className="card avoid-break">
            <div className="card-title">{sec.parcels}.1. Imputação dos Pagamentos (arts. 354 e 355 do CC)</div>
            <p className="field-hint" style={{ marginTop: 0 }}>
              Débito vencido apurado na data de cada pagamento; o valor pago quita primeiro os juros vencidos e
              depois o capital, das parcelas mais antigas para as mais recentes. Juros vencidos não pagos seguem
              apenas com correção monetária, salvo capitalização ou consolidação prevista no regime.
            </p>
            <div className="table-wrap">
              <table className="dm-table" style={{ fontSize: 12 }}>
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Pagamento</th>
                    <th className="num">Valor pago</th>
                    <th className="num">Capital vencido</th>
                    <th className="num">Juros vencidos</th>
                    <th className="num">Imputado em juros</th>
                    <th className="num">Imputado em capital</th>
                    <th className="num">Capital após</th>
                    <th className="num">Juros após</th>
                  </tr>
                </thead>
                <tbody>
                  {result.imputation.map((r) => (
                    <tr key={r.paymentId}>
                      <td>{formatDateBR(r.date)}</td>
                      <td>
                        {r.description || 'Pagamento'}
                        {r.excess > 0 && (
                          <div className="field-hint">Excedente em favor do devedor: {formatBRL(r.excess)}</div>
                        )}
                      </td>
                      <td className="num">{formatBRL(r.amount)}</td>
                      <td className="num">{formatBRL(r.dueCapital)}</td>
                      <td className="num">{formatBRL(r.dueInterest)}</td>
                      <td className="num">{formatBRL(r.toInterest)}</td>
                      <td className="num">{formatBRL(r.toCapital)}</td>
                      <td className="num">{formatBRL(r.capitalAfter)}</td>
                      <td className="num">{formatBRL(r.interestAfter)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {(result.finesResults.length > 0 || result.feesResults.length > 0) && (
          <div className="card">
            <div className="card-title">{sec.finesFees}. Demonstração – Multas e Honorários Advocatícios</div>
            <div className="table-wrap">
              <table className="dm-table">
                <thead>
                  <tr>
                    <th>Verba</th>
                    <th>Critério / Base de Cálculo</th>
                    <th className="num">Base</th>
                    <th className="num">Valor Apurado</th>
                  </tr>
                </thead>
                <tbody>
                  {result.finesResults.map((fr) => (
                    <tr key={fr.fine.id}>
                      <td><strong>{fr.fine.name}</strong></td>
                      <td>{fr.detail}</td>
                      <td className="num">{formatBRL(fr.baseAmount)}</td>
                      <td className="num money">{formatBRL(fr.amount)}</td>
                    </tr>
                  ))}
                  {result.feesResults.map((fr) => (
                    <React.Fragment key={fr.fee.id}>
                      <tr>
                        <td><strong>{fr.fee.name}</strong></td>
                        <td>{fr.detail}</td>
                        <td className="num">{formatBRL(fr.baseAmount)}</td>
                        <td className="num money">{formatBRL(fr.totalAmount)}</td>
                      </tr>
                      {fr.splits.length > 1 &&
                        fr.splits.map((sp) => (
                          <tr key={sp.split.id} style={{ background: 'var(--dm-paper-tint)' }}>
                            <td style={{ paddingLeft: 28, fontSize: 12 }}>
                              ↳ {splitName(sp.split, opts)} ({sp.split.role === 'EXEQUENTE' ? 'a cargo do exequente' : sp.split.role === 'TERCEIRO' ? 'terceiro' : 'a cargo do executado'})
                            </td>
                            <td style={{ fontSize: 12 }}>Cota de {sp.split.sharePercent}% (sem compensação – art. 85, § 14, CPC)</td>
                            <td></td>
                            <td className="num" style={{ fontWeight: 600 }}>{formatBRL(sp.amount)}</td>
                          </tr>
                        ))}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </>
    ),
  };

  return (
    <div>
      <div className="section-header no-print">
        <div>
          <h2 className="section-title">Demonstrativo / Memória de Cálculo</h2>
          <p className="section-subtitle">
            O arquivo baixado contém apenas o que estiver marcado em “Opções de exportação”. Clique
            em uma parcela para ver a auditoria mês a mês.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn" onClick={() => run('csv', () => exportCSV(latest.current.state, latest.current.result, db))}>
            <Download size={15} /> CSV
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy === 'xlsx'}
            onClick={() => run('xlsx', () => exportXLSX(latest.current.state, latest.current.result, db))}
          >
            <FileSpreadsheet size={15} /> Excel (.xlsx)
          </button>
          <button type="button" className="btn btn-primary" disabled={busy === 'print'} onClick={() => run('print', () => window.print())}>
            <Printer size={15} /> Imprimir / Salvar PDF
          </button>
        </div>
      </div>

      {/* Opções de exportação */}
      <div className="card no-print export-options">
        <div className="card-title" style={{ cursor: 'pointer' }} onClick={() => setShowOptions(!showOptions)}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Settings2 size={16} /> Opções de exportação – o que sai no PDF / Excel / CSV
          </span>
          {showOptions ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </div>
        {showOptions && (
          <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  onExportOptionsChange({ ...EXPORT_PRESETS.COMPLETO, headerText: opts.headerText, sectionOrder })
                }
              >
                Completo
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  onExportOptionsChange({
                    ...EXPORT_PRESETS.SEM_RESPONSAVEL,
                    headerText: opts.headerText,
                    sectionOrder,
                  })
                }
              >
                <EyeOff size={13} /> Sem dados do responsável
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onExportOptionsChange({ ...EXPORT_PRESETS.ANONIMO, headerText: '', sectionOrder })}
              >
                <EyeOff size={13} /> Anônimo (só números e critérios)
              </button>
            </div>
            <div className="options-grid">
              {OPTION_LABELS.map(([key, label, parent]) => {
                const disabled = parent ? !opts[parent as keyof ExportOptions] : false;
                return (
                  <label key={key} className="checkbox-row" style={{ opacity: disabled ? 0.45 : 1, paddingLeft: parent ? 18 : 0 }}>
                    <input
                      type="checkbox"
                      disabled={disabled}
                      checked={!!opts[key] && !disabled}
                      onChange={(e) => setOpt(key, e.target.checked)}
                    />
                    <span>{label}</span>
                  </label>
                );
              })}
            </div>

            {/* Ordem modular das seções */}
            <div className="section-order-box">
              <div className="section-order-head">
                <div>
                  <div className="section-order-title">Ordem das seções no demonstrativo</div>
                  <div className="field-hint">
                    Arraste os itens ou use as setas para reordenar a exibição na tela, no PDF, no Excel e no CSV.
                  </div>
                </div>
                {!isDefaultOrder && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setOrder([...DEFAULT_SECTION_ORDER])}
                  >
                    <RotateCcw size={13} /> Restaurar ordem padrão
                  </button>
                )}
              </div>
              <div className="section-order-list">
                {sectionOrder.map((id, idx) => {
                  const meta = REPORT_SECTION_META[id];
                  const hidden = id === 'CRITERIA' && !opts.showRegimeDetails;
                  return (
                    <div
                      key={id}
                      draggable
                      onDragStart={(e) => {
                        setDragIdx(idx);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (overIdx !== idx) setOverIdx(idx);
                      }}
                      onDragLeave={() => {
                        if (overIdx === idx) setOverIdx(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (dragIdx !== null) dropSection(dragIdx, idx);
                        setDragIdx(null);
                        setOverIdx(null);
                      }}
                      onDragEnd={() => {
                        setDragIdx(null);
                        setOverIdx(null);
                      }}
                      className={`section-order-item${dragIdx === idx ? ' is-dragging' : ''}${
                        overIdx === idx && dragIdx !== null && dragIdx !== idx ? ' is-over' : ''
                      }`}
                    >
                      <span className="section-order-grip" title="Arrastar para reordenar">
                        <GripVertical size={15} />
                      </span>
                      <span className="section-order-badge">{idx + 1}</span>
                      <div className="section-order-body" style={{ opacity: hidden ? 0.55 : 1 }}>
                        <span className="section-order-label">{meta.label}</span>
                        <span className="field-hint">
                          {meta.hint}
                          {hidden ? ' · oculto nas opções acima' : ''}
                        </span>
                      </div>
                      <div className="section-order-actions">
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={idx === 0}
                          onClick={() => moveSection(idx, -1)}
                          title="Mover para cima"
                          aria-label={`Mover ${meta.label} para cima`}
                        >
                          <ArrowUp size={14} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={idx === sectionOrder.length - 1}
                          onClick={() => moveSection(idx, 1)}
                          title="Mover para baixo"
                          aria-label={`Mover ${meta.label} para baixo`}
                        >
                          <ArrowDown size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="field" style={{ marginTop: 12 }}>
              <label>Texto livre no topo do demonstrativo (opcional)</label>
              <input
                value={opts.headerText}
                onChange={(e) => setOpt('headerText', e.target.value)}
                placeholder="Ex.: Cálculo apresentado pela parte exequente"
              />
            </div>
            {opts.showResponsible && !resp.name && (
              <div className="field-hint" style={{ marginTop: 8 }}>
                Nenhum responsável cadastrado (aba 1): nada será impresso nesse campo.
              </div>
            )}
          </>
        )}
      </div>

      {cloudErr && <div className="notice-box no-print">{cloudErr}</div>}
      {opts.showCalcId && !shownId && (
        <div className="field-hint no-print" style={{ marginBottom: 12 }}>
          {state.cloudSavedAt
            ? 'Há alterações posteriores ao último salvamento na nuvem: o identificador só sai no arquivo depois de salvar (o que é feito automaticamente ao exportar, se o token estiver configurado).'
            : 'Cálculo ainda não salvo na nuvem: o identificador só sai no arquivo depois do primeiro salvamento (menu "Salvar / Nuvem").'}
        </div>
      )}

      {result.warnings.length > 0 && (
        <div className="notice-box no-print">
          <strong>Avisos:</strong>
          <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
            {result.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {sectionOrder.map((id) => (
        <React.Fragment key={id}>{sections[id]}</React.Fragment>
      ))}

      {(opts.showSourcesFooter || opts.showGeneratedAt) && (
        <div className="report-footer">
          {opts.showSourcesFooter && (
            <span>
              Fontes oficiais: Banco Central do Brasil (SGS) e IBGE. Base de índices sincronizada em{' '}
              {db?.updatedAt ? new Date(db.updatedAt).toLocaleDateString('pt-BR') : '–'}.
            </span>
          )}
          {opts.showGeneratedAt && <span>Emitido em {new Date().toLocaleDateString('pt-BR')}.</span>}
        </div>
      )}

      {showResp && opts.showSignatureBlock && (
        <div className="signature-block avoid-break">
          <div>{[resp.city, today].filter(Boolean).join(', ')}.</div>
          <div className="signature-line" />
          <div><strong>{resp.name}</strong></div>
          {resp.qualification && <div>{resp.qualification}</div>}
          {opts.showResponsibleRegistration && resp.registration && <div>{resp.registration}</div>}
          {opts.showResponsibleOrganization && resp.organization && <div>{resp.organization}</div>}
          {opts.showResponsibleContact && (resp.email || resp.phone) && (
            <div>{[resp.email, resp.phone].filter(Boolean).join(' · ')}</div>
          )}
        </div>
      )}
    </div>
  );
};
