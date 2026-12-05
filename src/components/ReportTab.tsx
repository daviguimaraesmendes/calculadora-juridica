import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Download, Printer } from 'lucide-react';
import type {
  CalculationResult,
  CalculationState,
  IndicesDatabase,
} from '../types/calculator';
import {
  downloadFile,
  formatBRL,
  formatDateBR,
  formatFactor,
  formatPercent,
  formatYMBR,
} from '../utils/format';

interface Props {
  state: CalculationState;
  result: CalculationResult;
  db: IndicesDatabase | null;
}

export const ReportTab: React.FC<Props> = ({ state, result, db }) => {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const toggleExpand = (id: string) => {
    const next = new Set(expandedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpandedIds(next);
  };

  const exportCSV = () => {
    const headers = [
      'Data',
      'Categoria',
      'Descricao',
      'Regime',
      'Original',
      'Fator',
      'Corrigido',
      'Juros_%',
      'Juros_R$',
      'Subtotal',
    ];
    const rows = result.parcelResults.map((pr) => [
      formatDateBR(pr.parcel.date),
      pr.parcel.category,
      `"${(pr.parcel.description || '').replace(/"/g, '""')}"`,
      `"${pr.regimeName.replace(/"/g, '""')}"`,
      pr.originalAmount.toFixed(2).replace('.', ','),
      pr.correctionFactor.toFixed(6).replace('.', ','),
      pr.correctedAmount.toFixed(2).replace('.', ','),
      pr.totalInterestRatePercent.toFixed(4).replace('.', ','),
      (pr.interestAmount + pr.compensatoryAmount).toFixed(2).replace('.', ','),
      pr.signedSubtotal.toFixed(2).replace('.', ','),
    ]);

    rows.push([]);
    rows.push(['RESUMO', '', '', '', '', '', '', '', '', '']);
    rows.push(['Principal atualizado', '', '', '', '', '', '', '', '', result.principalTotal.toFixed(2).replace('.', ',')]);
    rows.push(['Ressarcimentos / Custas', '', '', '', '', '', '', '', '', result.custasTotal.toFixed(2).replace('.', ',')]);
    rows.push(['Abatimentos atualizados', '', '', '', '', '', '', '', '', (-result.abatimentosUpdated).toFixed(2).replace('.', ',')]);
    rows.push(['Multas processuais', '', '', '', '', '', '', '', '', result.totalFines.toFixed(2).replace('.', ',')]);
    rows.push(['Honorarios (a cargo do Executado)', '', '', '', '', '', '', '', '', result.totalFeesExecutado.toFixed(2).replace('.', ',')]);
    rows.push(['TOTAL GERAL EXECUTADO', '', '', '', '', '', '', '', '', result.grandTotalExecutado.toFixed(2).replace('.', ',')]);

    const csv = '\uFEFF' + [headers.join(';'), ...rows.map((r) => r.join(';'))].join('\n');
    const slug = (state.caseInfo.processNumber || 'calculo-juridico').replace(/[^0-9a-zA-Z_-]/g, '');
    downloadFile(`memoria-calculo-${slug}.csv`, csv, 'text/csv;charset=utf-8;');
  };

  const exequentes = state.caseInfo.parties.filter((p) => p.role === 'EXEQUENTE');
  const executados = state.caseInfo.parties.filter((p) => p.role === 'EXECUTADO');

  return (
    <div>
      <div className="section-header no-print">
        <div>
          <h2 className="section-title">Demonstrativo / Memória de Cálculo</h2>
          <p className="section-subtitle">
            Pronto para impressão em PDF (juntada no PJe/eproc) ou exportação em CSV/Excel. Clique em
            qualquer parcela para auditar o detalhamento mês a mês.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn" onClick={exportCSV}>
            <Download size={15} /> Exportar CSV (Excel)
          </button>
          <button type="button" className="btn btn-primary" onClick={() => window.print()}>
            <Printer size={15} /> Imprimir / Salvar PDF
          </button>
        </div>
      </div>

      {/* Cabeçalho formal do demonstrativo */}
      <div className="card-tint">
        <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--dm-accent)' }}>
          Demonstrativo Discriminado e Atualizado do Débito
        </div>
        <h3 style={{ margin: '4px 0 10px', fontSize: 17, color: 'var(--dm-ink)' }}>
          {state.title || state.caseInfo.phase || 'Memória de Cálculo'}
        </h3>
        <div className="grid-3" style={{ fontSize: 12.5 }}>
          <div>
            <strong>Processo:</strong> {state.caseInfo.processNumber || 'Não informado'}
          </div>
          <div>
            <strong>Juízo:</strong> {state.caseInfo.court || 'Não informado'}
          </div>
          <div>
            <strong>Data-base da atualização:</strong> {formatDateBR(state.caseInfo.baseDate)}
          </div>
          <div>
            <strong>Exequente(s):</strong>{' '}
            {exequentes.length > 0
              ? exequentes.map((p) => `${p.name}${p.document ? ` (${p.document})` : ''}`).join('; ')
              : '–'}
          </div>
          <div>
            <strong>Executado(s):</strong>{' '}
            {executados.length > 0
              ? executados.map((p) => `${p.name}${p.document ? ` (${p.document})` : ''}`).join('; ')
              : '–'}
          </div>
          <div>
            <strong>Marcos:</strong>{' '}
            {[
              state.caseInfo.filingDate && `Ajuiz.: ${formatDateBR(state.caseInfo.filingDate)}`,
              state.caseInfo.citationDate && `Cit.: ${formatDateBR(state.caseInfo.citationDate)}`,
              state.caseInfo.judgmentDate && `Sent.: ${formatDateBR(state.caseInfo.judgmentDate)}`,
            ]
              .filter(Boolean)
              .join(' · ') || '–'}
          </div>
        </div>
        {state.caseInfo.notes && (
          <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--dm-line)', fontSize: 12.5 }}>
            <strong>Notas metodológicas:</strong> {state.caseInfo.notes}
          </div>
        )}
      </div>

      {result.warnings.length > 0 && (
        <div className="notice-box no-print">
          <strong>Avisos de competência:</strong>
          <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
            {result.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Quadro analítico de parcelas */}
      <div className="card">
        <div className="card-title">1. Quadro Analítico de Parcelas e Ressarcimentos</div>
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
                  return (
                    <React.Fragment key={pr.parcel.id}>
                      <tr
                        onClick={() => toggleExpand(pr.parcel.id)}
                        style={{ cursor: 'pointer' }}
                      >
                        <td className="no-print">
                          {isExp ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        </td>
                        <td>{formatDateBR(pr.parcel.date)}</td>
                        <td>
                          <strong>{pr.parcel.description}</strong>
                          {pr.parcel.category === 'CUSTAS_RESSARCIMENTO' && (
                            <span className="pill" style={{ marginLeft: 6 }}>
                              Custas
                            </span>
                          )}
                          {isAbat && (
                            <span className="pill pill-negative" style={{ marginLeft: 6 }}>
                              Abatimento
                            </span>
                          )}
                        </td>
                        <td style={{ fontSize: 12, color: 'var(--dm-text-soft)' }}>
                          {pr.regimeName}
                          <br />
                          Juros desde: {formatDateBR(pr.effectiveInterestStart)}
                        </td>
                        <td className="num">{formatBRL(pr.originalAmount)}</td>
                        <td className="num">{formatFactor(pr.correctionFactor)}</td>
                        <td className="num">{formatBRL(pr.correctedAmount)}</td>
                        <td className="num">{formatPercent(pr.totalInterestRatePercent, 2)}</td>
                        <td className="num">
                          {formatBRL(pr.interestAmount + pr.compensatoryAmount)}
                        </td>
                        <td className={`num ${isAbat ? '' : 'money'}`}>
                          {isAbat ? `− ${formatBRL(pr.subtotal)}` : formatBRL(pr.subtotal)}
                        </td>
                      </tr>

                      {isExp && pr.months.length > 0 && (
                        <tr>
                          <td colSpan={10} style={{ background: 'var(--dm-paper-tint)', padding: 14 }}>
                            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, color: 'var(--dm-ink)' }}>
                              Auditoria mês a mês ({pr.months.length} competências)
                            </div>
                            <div className="table-wrap" style={{ maxHeight: 280, overflowY: 'auto' }}>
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
                                      <td>{formatYMBR(m.month)}</td>
                                      <td>{m.periodLabel}</td>
                                      <td>
                                        {m.correctionIndex}
                                        {m.missingIndexWarning && ' *'}
                                      </td>
                                      <td className="num">{formatPercent(m.correctionRate, 4)}</td>
                                      <td className="num">{formatFactor(m.correctionFactor)}</td>
                                      <td className="num">{formatBRL(m.correctedBalance)}</td>
                                      <td>{m.interestType}</td>
                                      <td className="num">
                                        {formatPercent(m.interestRate + m.compensatoryRate, 4)}
                                      </td>
                                      <td className="num">{formatBRL(m.interestAccruedMonth)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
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
      </div>

      {/* Multas e Honorários */}
      {(result.finesResults.length > 0 || result.feesResults.length > 0) && (
        <div className="card">
          <div className="card-title">2. Multas Processuais e Honorários Advocatícios</div>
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
                    <td>
                      <strong>{fr.fine.name}</strong>
                    </td>
                    <td>{fr.detail}</td>
                    <td className="num">{formatBRL(fr.baseAmount)}</td>
                    <td className="num money">{formatBRL(fr.amount)}</td>
                  </tr>
                ))}
                {result.feesResults.map((fr) => (
                  <React.Fragment key={fr.fee.id}>
                    <tr>
                      <td>
                        <strong>{fr.fee.name}</strong>
                      </td>
                      <td>{fr.detail}</td>
                      <td className="num">{formatBRL(fr.baseAmount)}</td>
                      <td className="num money">{formatBRL(fr.totalAmount)}</td>
                    </tr>
                    {fr.splits.length > 1 &&
                      fr.splits.map((sp) => (
                        <tr key={sp.split.id} style={{ background: 'var(--dm-paper-tint)' }}>
                          <td style={{ paddingLeft: 28, fontSize: 12 }}>
                            ↳ Rateio: {sp.split.partyName} ({sp.split.role})
                          </td>
                          <td style={{ fontSize: 12 }}>
                            Cota de {sp.split.sharePercent}% (sem compensação – art. 85, § 14, CPC)
                          </td>
                          <td></td>
                          <td className="num" style={{ fontWeight: 600 }}>
                            {formatBRL(sp.amount)}
                          </td>
                        </tr>
                      ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Resumo consolidado */}
      <div className="card">
        <div className="card-title">3. Resumo Consolidado da Conta</div>
        <div className="table-wrap">
          <table className="dm-table">
            <tbody>
              <tr>
                <td>Principal – valor histórico</td>
                <td className="num">{formatBRL(result.principalOriginal)}</td>
              </tr>
              <tr>
                <td>Principal – corrigido monetariamente</td>
                <td className="num">{formatBRL(result.principalCorrected)}</td>
              </tr>
              <tr>
                <td>Juros moratórios / compensatórios sobre o principal</td>
                <td className="num">{formatBRL(result.principalInterest)}</td>
              </tr>
              {result.custasTotal > 0 && (
                <tr>
                  <td>Ressarcimentos / Custas processuais atualizadas</td>
                  <td className="num">{formatBRL(result.custasTotal)}</td>
                </tr>
              )}
              {result.abatimentosUpdated > 0 && (
                <tr>
                  <td>(−) Abatimentos / Pagamentos parciais atualizados</td>
                  <td className="num">− {formatBRL(result.abatimentosUpdated)}</td>
                </tr>
              )}
              <tr>
                <td>
                  <strong>Subtotal líquido da condenação</strong>
                </td>
                <td className="num">
                  <strong>{formatBRL(result.condenacaoLiquida)}</strong>
                </td>
              </tr>
              {result.totalFines > 0 && (
                <tr>
                  <td>(+) Multas processuais / contratuais</td>
                  <td className="num">{formatBRL(result.totalFines)}</td>
                </tr>
              )}
              {result.totalFeesExecutado > 0 && (
                <tr>
                  <td>(+) Honorários advocatícios a cargo do Executado</td>
                  <td className="num">{formatBRL(result.totalFeesExecutado)}</td>
                </tr>
              )}
              <tr style={{ background: 'var(--dm-paper-tint)' }}>
                <td style={{ fontSize: 15, fontWeight: 700, color: 'var(--dm-ink)' }}>
                  TOTAL GERAL DO DÉBITO (A CARGO DO EXECUTADO)
                </td>
                <td className="num money" style={{ fontSize: 16 }}>
                  {formatBRL(result.grandTotalExecutado)}
                </td>
              </tr>
              {result.totalFeesExequente > 0 && (
                <tr>
                  <td>
                    Honorários advocatícios a cargo do Exequente (sucumbência recíproca – vedada
                    compensação, art. 85, § 14, CPC)
                  </td>
                  <td className="num money">{formatBRL(result.totalFeesExequente)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div
          style={{
            marginTop: 14,
            fontSize: 11.5,
            color: 'var(--dm-text-soft)',
            display: 'flex',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <span>
            Fontes oficiais: Banco Central do Brasil (SGS) e IBGE (SIDRA). Base sincronizada em{' '}
            {db?.updatedAt ? new Date(db.updatedAt).toLocaleString('pt-BR') : '–'}.
          </span>
          <span>Davi Guimarães Mendes – OAB/CE 35.999</span>
        </div>
      </div>
    </div>
  );
};
