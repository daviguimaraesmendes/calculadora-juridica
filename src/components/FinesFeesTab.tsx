import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type {
  AttorneyFee,
  CaseInfo,
  CustomSeries,
  IndicesDatabase,
  FeeBase,
  FeeMode,
  FeeResult,
  FeeSplit,
  FineBase,
  FineResult,
  FineType,
  ProceduralFine,
  UpdateRegime,
} from '../types/calculator';
import { formatBRL } from '../utils/format';
import { makeSeriesContext, type SeriesContext } from '../engine/series';
import { SeriesSelect } from './SeriesSelect';

interface Props {
  fines: ProceduralFine[];
  fees: AttorneyFee[];
  finesResults: FineResult[];
  feesResults: FeeResult[];
  regimes: UpdateRegime[];
  defaultRegimeId: string;
  onChangeFines: (fines: ProceduralFine[]) => void;
  onChangeFees: (fees: AttorneyFee[]) => void;
  caseInfo: CaseInfo;
  onChangeCaseInfo: (next: CaseInfo) => void;
  db: IndicesDatabase | null;
  customSeries: CustomSeries[];
}

/** Campos do valor da causa exigidos quando a base é o valor da causa atualizado. */
const CaseValueFields: React.FC<{
  caseInfo: CaseInfo;
  onChangeCaseInfo: (next: CaseInfo) => void;
  correction: string;
  onCorrection: (v: string) => void;
  ctx: SeriesContext;
  regimeName: string;
}> = ({ caseInfo, onChangeCaseInfo, correction, onCorrection, ctx, regimeName }) => {
  const from = caseInfo.caseValueDate || caseInfo.filingDate;
  return (
    <div className="case-value-box">
      <div className="field">
        <label>Valor da causa (R$)</label>
        <input
          type="number"
          step="0.01"
          min="0"
          value={caseInfo.caseValue || ''}
          onChange={(e) => onChangeCaseInfo({ ...caseInfo, caseValue: Number(e.target.value) || 0 })}
          placeholder="0,00"
        />
      </div>
      <div className="field">
        <label>Data do ajuizamento</label>
        <input
          type="date"
          value={caseInfo.filingDate}
          onChange={(e) => onChangeCaseInfo({ ...caseInfo, filingDate: e.target.value })}
        />
        {caseInfo.caseValueDate && caseInfo.caseValueDate !== caseInfo.filingDate && (
          <span className="field-hint">Atualização a partir de {caseInfo.caseValueDate.split('-').reverse().join('/')} (definida na aba 1).</span>
        )}
      </div>
      <div className="field" style={{ gridColumn: 'span 2' }}>
        <label>Correção monetária do valor da causa</label>
        <SeriesSelect
          value={correction}
          onChange={onCorrection}
          ctx={ctx}
          kinds={['correction', 'selic', 'interest']}
          leading={[
            { value: '', label: `Regime padrão do cálculo (${regimeName})` },
            { value: 'NONE', label: 'Sem correção (valor nominal)' },
          ]}
        />
      </div>
      {(!caseInfo.caseValue || !from) && (
        <div className="field-hint" style={{ gridColumn: '1 / -1', color: 'var(--dm-accent-strong)' }}>
          Informe o valor da causa e a data do ajuizamento para que a base seja atualizada.
        </div>
      )}
    </div>
  );
};

export const FinesFeesTab: React.FC<Props> = ({
  fines,
  fees,
  finesResults,
  feesResults,
  regimes,
  defaultRegimeId,
  onChangeFines,
  onChangeFees,
  caseInfo,
  onChangeCaseInfo,
  db,
  customSeries,
}) => {
  const ctx = React.useMemo(() => makeSeriesContext(db, customSeries), [db, customSeries]);
  const defaultRegimeName = regimes.find((r) => r.id === defaultRegimeId)?.name || '–';
  type FinePreset = 'ART_523' | 'ART_81' | 'ART_774' | 'ART_77' | 'EMBARGOS' | 'AGRAVO' | 'ASTREINTES' | 'CUSTOM';
  const addFinePreset = (preset: FinePreset) => {
    const id = `fine-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const presets: Record<typeof preset, ProceduralFine> = {
      ART_523: {
        id,
        name: 'Multa do art. 523, § 1º, do CPC (10%)',
        type: 'ART_523_CPC',
        enabled: true,
        rateOrAmount: 10,
        base: 'CONDENACAO_LIQUIDA',
      },
      ART_81: {
        id,
        name: 'Multa por litigância de má-fé (art. 81, CPC)',
        type: 'ART_81_MA_FE',
        enabled: true,
        rateOrAmount: 5,
        base: 'VALOR_CAUSA',
        caseValueCorrection: '',
      },
      ART_77: {
        id,
        name: 'Multa por ato atentatório à dignidade da justiça (art. 77, § 2º, CPC)',
        type: 'ART_77_DIGNIDADE',
        enabled: true,
        rateOrAmount: 10,
        base: 'VALOR_CAUSA',
        caseValueCorrection: '',
      },
      EMBARGOS: {
        id,
        name: 'Multa por embargos de declaração protelatórios (art. 1.026, § 2º, CPC)',
        type: 'EMBARGOS_PROTELATORIOS',
        enabled: true,
        rateOrAmount: 2,
        base: 'VALOR_CAUSA',
        caseValueCorrection: '',
      },
      AGRAVO: {
        id,
        name: 'Multa em agravo interno (art. 1.021, § 4º, CPC)',
        type: 'AGRAVO_INTERNO',
        enabled: true,
        rateOrAmount: 1,
        base: 'VALOR_CAUSA',
        caseValueCorrection: '',
      },
      ART_774: {
        id,
        name: 'Multa por ato atentatório à dignidade da justiça (art. 774, CPC)',
        type: 'ART_774_ATO_ATENTATORIO',
        enabled: true,
        rateOrAmount: 20,
        base: 'CONDENACAO_LIQUIDA',
      },
      ASTREINTES: {
        id,
        name: 'Multa diária (astreintes)',
        type: 'ASTREINTES',
        enabled: true,
        rateOrAmount: 500,
        days: 10,
        base: 'VALOR_FIXO',
      },
      CUSTOM: {
        id,
        name: 'Multa contratual / moratória',
        type: 'CONTRATUAL',
        enabled: true,
        rateOrAmount: 10,
        base: 'APENAS_PRINCIPAL_CORRIGIDO',
      },
    };
    onChangeFines([...fines, presets[preset]]);
  };

  const updateFine = (id: string, patch: Partial<ProceduralFine>) => {
    onChangeFines(fines.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const removeFine = (id: string) => {
    onChangeFines(fines.filter((f) => f.id !== id));
  };

  const addFeePreset = (
    preset: 'CONHECIMENTO' | 'CUMPRIMENTO_523' | 'RECURSAL' | 'FIXO' | 'RECIPROCA'
  ) => {
    const id = `fee-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const presets: Record<typeof preset, AttorneyFee> = {
      CONHECIMENTO: {
        id,
        name: 'Honorários sucumbenciais – fase de conhecimento (art. 85, § 2º, CPC)',
        enabled: true,
        mode: 'PERCENTAGE',
        rateOrAmount: 10,
        base: 'CONDENACAO_TOTAL',
        splits: [
          {
            id: `sp-${Date.now()}-1`,
            partyName: 'Executado',
            role: 'EXECUTADO',
            sharePercent: 100,
          },
        ],
      },
      CUMPRIMENTO_523: {
        id,
        name: 'Honorários do cumprimento de sentença (art. 523, § 1º, CPC)',
        enabled: true,
        mode: 'PERCENTAGE',
        rateOrAmount: 10,
        base: 'CONDENACAO_LIQUIDA',
        splits: [
          {
            id: `sp-${Date.now()}-1`,
            partyName: 'Executado',
            role: 'EXECUTADO',
            sharePercent: 100,
          },
        ],
      },
      RECURSAL: {
        id,
        name: 'Majoração recursal de honorários (art. 85, § 11, CPC)',
        enabled: true,
        mode: 'PERCENTAGE',
        rateOrAmount: 2,
        base: 'CONDENACAO_TOTAL',
        splits: [
          {
            id: `sp-${Date.now()}-1`,
            partyName: 'Executado',
            role: 'EXECUTADO',
            sharePercent: 100,
          },
        ],
      },
      FIXO: {
        id,
        name: 'Honorários arbitrados por equidade / valor certo (art. 85, § 8º, CPC)',
        enabled: true,
        mode: 'FIXED',
        rateOrAmount: 5000,
        base: 'CONDENACAO_TOTAL',
        regimeId: defaultRegimeId,
        splits: [
          {
            id: `sp-${Date.now()}-1`,
            partyName: 'Executado',
            role: 'EXECUTADO',
            sharePercent: 100,
          },
        ],
      },
      RECIPROCA: {
        id,
        name: 'Honorários com sucumbência recíproca / rateio (art. 85, § 14, CPC)',
        enabled: true,
        mode: 'PERCENTAGE',
        rateOrAmount: 10,
        base: 'CONDENACAO_TOTAL',
        splits: [
          {
            id: `sp-${Date.now()}-1`,
            partyName: 'Executado (70%)',
            role: 'EXECUTADO',
            sharePercent: 70,
          },
          {
            id: `sp-${Date.now()}-2`,
            partyName: 'Exequente (30%)',
            role: 'EXEQUENTE',
            sharePercent: 30,
          },
        ],
      },
    };
    onChangeFees([...fees, presets[preset]]);
  };

  const updateFee = (id: string, patch: Partial<AttorneyFee>) => {
    onChangeFees(fees.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const removeFee = (id: string) => {
    onChangeFees(fees.filter((f) => f.id !== id));
  };

  const addSplit = (fee: AttorneyFee) => {
    const next: FeeSplit = {
      id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      partyName: 'Parte / Litisconsorte',
      role: 'EXECUTADO',
      sharePercent: 50,
    };
    updateFee(fee.id, { splits: [...fee.splits, next] });
  };

  const updateSplit = (fee: AttorneyFee, splitId: string, patch: Partial<FeeSplit>) => {
    updateFee(fee.id, {
      splits: fee.splits.map((s) => (s.id === splitId ? { ...s, ...patch } : s)),
    });
  };

  const removeSplit = (fee: AttorneyFee, splitId: string) => {
    if (fee.splits.length <= 1) return;
    updateFee(fee.id, { splits: fee.splits.filter((s) => s.id !== splitId) });
  };

  return (
    <div>
      {/* MULTAS PROCESSUAIS */}
      <div className="section-header">
        <div>
          <h2 className="section-title">Multas Processuais e Contratuais</h2>
          <p className="section-subtitle">
            Configure multas do CPC (art. 523, § 1º; art. 81; art. 774), astreintes ou multas
            contratuais com escolha livre da base de cálculo.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-sm" onClick={() => addFinePreset('ART_523')}>
            <Plus size={13} /> Art. 523 CPC (10%)
          </button>
          <button type="button" className="btn btn-sm" onClick={() => addFinePreset('ART_81')}>
            <Plus size={13} /> Má-fé (Art. 81)
          </button>
          <button type="button" className="btn btn-sm" onClick={() => addFinePreset('ART_77')}>
            <Plus size={13} /> Art. 77, § 2º
          </button>
          <button type="button" className="btn btn-sm" onClick={() => addFinePreset('ART_774')}>
            <Plus size={13} /> Art. 774
          </button>
          <button type="button" className="btn btn-sm" onClick={() => addFinePreset('EMBARGOS')}>
            <Plus size={13} /> Embargos protelatórios
          </button>
          <button type="button" className="btn btn-sm" onClick={() => addFinePreset('AGRAVO')}>
            <Plus size={13} /> Agravo interno
          </button>
          <button type="button" className="btn btn-sm" onClick={() => addFinePreset('ASTREINTES')}>
            <Plus size={13} /> Astreintes
          </button>
          <button type="button" className="btn btn-sm" onClick={() => addFinePreset('CUSTOM')}>
            <Plus size={13} /> Outra Multa
          </button>
        </div>
      </div>

      {fines.length === 0 ? (
        <div className="card">
          <p className="section-subtitle">Nenhuma multa adicionada.</p>
        </div>
      ) : (
        fines.map((fine) => {
          const res = finesResults.find((r) => r.fine.id === fine.id);
          return (
            <div key={fine.id} className="card">
              <div className="card-title">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={fine.enabled}
                    onChange={(e) => updateFine(fine.id, { enabled: e.target.checked })}
                  />
                  <span>{fine.name}</span>
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span className="money">{res ? formatBRL(res.amount) : 'R$ 0,00'}</span>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => removeFine(fine.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              <div className="grid-4">
                <div className="field" style={{ gridColumn: 'span 2' }}>
                  <label>Descrição</label>
                  <input
                    value={fine.name}
                    onChange={(e) => updateFine(fine.id, { name: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Tipo</label>
                  <select
                    value={fine.type}
                    onChange={(e) => updateFine(fine.id, { type: e.target.value as FineType })}
                  >
                    <option value="ART_523_CPC">Art. 523, § 1º, CPC</option>
                    <option value="ART_81_MA_FE">Litigância de má-fé (Art. 81)</option>
                    <option value="ART_774_ATO_ATENTATORIO">Ato atentatório (Art. 774)</option>
                    <option value="ART_77_DIGNIDADE">Ato atentatório (Art. 77, § 2º)</option>
                    <option value="EMBARGOS_PROTELATORIOS">Embargos protelatórios (Art. 1.026, § 2º)</option>
                    <option value="AGRAVO_INTERNO">Agravo interno (Art. 1.021, § 4º)</option>
                    <option value="ASTREINTES">Astreintes (multa diária)</option>
                    <option value="CONTRATUAL">Multa contratual</option>
                    <option value="CUSTOM">Outra</option>
                  </select>
                </div>

                {fine.type === 'ASTREINTES' ? (
                  <>
                    <div className="field">
                      <label>Valor Diário (R$)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={fine.rateOrAmount}
                        onChange={(e) =>
                          updateFine(fine.id, { rateOrAmount: Number(e.target.value) || 0 })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>Nº de Dias</label>
                      <input
                        type="number"
                        min="0"
                        value={fine.days || 0}
                        onChange={(e) =>
                          updateFine(fine.id, { days: Number(e.target.value) || 0 })
                        }
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="field">
                      <label>Base de Cálculo</label>
                      <select
                        value={fine.base}
                        onChange={(e) => updateFine(fine.id, { base: e.target.value as FineBase })}
                      >
                        <option value="CONDENACAO_LIQUIDA">
                          Saldo líquido após abatimentos (art. 523, § 2º)
                        </option>
                        <option value="CONDENACAO_TOTAL">Condenação total (Principal + Juros)</option>
                        <option value="CONDENACAO_MAIS_CUSTAS">Condenação + Custas</option>
                        <option value="APENAS_PRINCIPAL_CORRIGIDO">
                          Apenas Principal corrigido (sem juros)
                        </option>
                        <option value="VALOR_CAUSA">Valor da causa atualizado (desde o ajuizamento)</option>
                        <option value="VALOR_FIXO">Valor fixo (R$)</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>{fine.base === 'VALOR_FIXO' ? 'Valor Fixo (R$)' : 'Alíquota (%)'}</label>
                      <input
                        type="number"
                        step="0.01"
                        value={fine.rateOrAmount}
                        onChange={(e) =>
                          updateFine(fine.id, { rateOrAmount: Number(e.target.value) || 0 })
                        }
                      />
                    </div>
                  </>
                )}

                {(fine.base === 'VALOR_FIXO' || fine.type === 'ASTREINTES') && (
                  <>
                    <div className="field">
                      <label>Atualizar desde (opcional)</label>
                      <input
                        type="date"
                        value={fine.updateFromDate || ''}
                        onChange={(e) => updateFine(fine.id, { updateFromDate: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label>Regime de Atualização</label>
                      <select
                        value={fine.regimeId || defaultRegimeId}
                        onChange={(e) => updateFine(fine.id, { regimeId: e.target.value })}
                      >
                        {regimes.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}
              </div>

              {fine.base === 'VALOR_CAUSA' && fine.type !== 'ASTREINTES' && (
                <CaseValueFields
                  caseInfo={caseInfo}
                  onChangeCaseInfo={onChangeCaseInfo}
                  correction={fine.caseValueCorrection ?? ''}
                  onCorrection={(v) => updateFine(fine.id, { caseValueCorrection: v })}
                  ctx={ctx}
                  regimeName={defaultRegimeName}
                />
              )}

              <div style={{ marginTop: 12, display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={!!fine.includeInFeeBase}
                    onChange={(e) => updateFine(fine.id, { includeInFeeBase: e.target.checked })}
                  />
                  <span>Integra a base de cálculo dos honorários sucumbenciais</span>
                </label>
                {res && <span className="field-hint">{res.detail} · base {formatBRL(res.baseAmount)}</span>}
              </div>
            </div>
          );
        })
      )}

      {/* HONORÁRIOS ADVOCATÍCIOS */}
      <div className="section-header" style={{ marginTop: 32 }}>
        <div>
          <h2 className="section-title">Honorários Advocatícios Sucumbenciais</h2>
          <p className="section-subtitle">
            Adicione múltiplas verbas (conhecimento, cumprimento de sentença – art. 523, § 1º,
            majoração recursal, valor certo) com bases distintas e rateio entre partes sem
            compensação (art. 85, § 14, CPC).
          </p>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => addFeePreset('CONHECIMENTO')}
          >
            <Plus size={13} /> Conhecimento (%)
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => addFeePreset('CUMPRIMENTO_523')}
          >
            <Plus size={13} /> Cumprimento Art. 523 (10%)
          </button>
          <button type="button" className="btn btn-sm" onClick={() => addFeePreset('RECURSAL')}>
            <Plus size={13} /> Majoração Recursal
          </button>
          <button type="button" className="btn btn-sm" onClick={() => addFeePreset('FIXO')}>
            <Plus size={13} /> Valor Certo (R$)
          </button>
          <button type="button" className="btn btn-sm" onClick={() => addFeePreset('RECIPROCA')}>
            <Plus size={13} /> Sucumbência Recíproca / Rateio
          </button>
        </div>
      </div>

      {fees.length === 0 ? (
        <div className="card">
          <p className="section-subtitle">Nenhuma verba honorária adicionada.</p>
        </div>
      ) : (
        fees.map((fee) => {
          const res = feesResults.find((r) => r.fee.id === fee.id);
          return (
            <div key={fee.id} className="card">
              <div className="card-title">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={fee.enabled}
                    onChange={(e) => updateFee(fee.id, { enabled: e.target.checked })}
                  />
                  <span>{fee.name}</span>
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span className="money">{res ? formatBRL(res.totalAmount) : 'R$ 0,00'}</span>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => removeFee(fee.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              <div className="grid-4">
                <div className="field" style={{ gridColumn: 'span 2' }}>
                  <label>Descrição da Verba</label>
                  <input
                    value={fee.name}
                    onChange={(e) => updateFee(fee.id, { name: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Modalidade</label>
                  <select
                    value={fee.mode}
                    onChange={(e) => updateFee(fee.id, { mode: e.target.value as FeeMode })}
                  >
                    <option value="PERCENTAGE">Percentual (%)</option>
                    <option value="FIXED">Valor Certo (R$)</option>
                  </select>
                </div>
                <div className="field">
                  <label>{fee.mode === 'FIXED' ? 'Valor Certo (R$)' : 'Percentual (%)'}</label>
                  <input
                    type="number"
                    step="0.01"
                    value={fee.rateOrAmount}
                    onChange={(e) =>
                      updateFee(fee.id, { rateOrAmount: Number(e.target.value) || 0 })
                    }
                  />
                </div>

                {fee.mode === 'PERCENTAGE' ? (
                  <div className="field" style={{ gridColumn: 'span 2' }}>
                    <label>Base de Cálculo</label>
                    <select
                      value={fee.base}
                      onChange={(e) => updateFee(fee.id, { base: e.target.value as FeeBase })}
                    >
                      <option value="CONDENACAO_TOTAL">
                        Total da condenação (Principal corrigido + Juros)
                      </option>
                      <option value="CONDENACAO_LIQUIDA">
                        Saldo líquido após abatimentos (art. 523, § 2º, CPC)
                      </option>
                      <option value="CONDENACAO_MAIS_CUSTAS">
                        Condenação + Ressarcimentos / Custas
                      </option>
                      <option value="CONDENACAO_MAIS_MULTAS">
                        Saldo líquido + todas as multas
                      </option>
                      <option value="APENAS_PRINCIPAL_CORRIGIDO">
                        Apenas Principal corrigido (sem juros)
                      </option>
                      <option value="VALOR_CAUSA">
                        Valor da causa atualizado (desde o ajuizamento)
                      </option>
                    </select>
                    {!['CONDENACAO_MAIS_MULTAS', 'APENAS_PRINCIPAL_CORRIGIDO', 'VALOR_CAUSA'].includes(fee.base) &&
                      fines.some((f) => f.enabled && f.includeInFeeBase) && (
                        <span className="field-hint">Somam-se à base as multas marcadas como integrantes da base dos honorários.</span>
                      )}
                  </div>
                ) : (
                  <>
                    <div className="field">
                      <label>Atualizar desde (arbitramento / trânsito)</label>
                      <input
                        type="date"
                        value={fee.updateFromDate || ''}
                        onChange={(e) => updateFee(fee.id, { updateFromDate: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label>Regime de Atualização</label>
                      <select
                        value={fee.regimeId || defaultRegimeId}
                        onChange={(e) => updateFee(fee.id, { regimeId: e.target.value })}
                      >
                        {regimes.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}
              </div>

              {fee.mode === 'PERCENTAGE' && fee.base === 'VALOR_CAUSA' && (
                <CaseValueFields
                  caseInfo={caseInfo}
                  onChangeCaseInfo={onChangeCaseInfo}
                  correction={fee.caseValueCorrection ?? ''}
                  onCorrection={(v) => updateFee(fee.id, { caseValueCorrection: v })}
                  ctx={ctx}
                  regimeName={defaultRegimeName}
                />
              )}
              {res && fee.mode === 'PERCENTAGE' && (
                <div className="field-hint" style={{ marginTop: 8 }}>
                  {res.detail} · base {formatBRL(res.baseAmount)}
                </div>
              )}

              {/* Rateio entre partes */}
              <div
                style={{
                  marginTop: 14,
                  paddingTop: 12,
                  borderTop: '1px solid var(--dm-line)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 8,
                  }}
                >
                  <strong style={{ fontSize: 12, color: 'var(--dm-ink)' }}>
                    Rateio / Responsabilidade pelo Pagamento (vedada compensação – art. 85, § 14,
                    CPC)
                  </strong>
                  <button type="button" className="btn btn-sm" onClick={() => addSplit(fee)}>
                    <Plus size={12} /> Adicionar parte no rateio
                  </button>
                </div>

                {fee.splits.map((sp) => {
                  const spRes = res?.splits.find((s) => s.split.id === sp.id);
                  return (
                    <div
                      key={sp.id}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '150px 1fr 110px 140px 36px',
                        gap: 8,
                        alignItems: 'center',
                        marginBottom: 6,
                      }}
                    >
                      <select
                        value={sp.role}
                        onChange={(e) =>
                          updateSplit(fee, sp.id, {
                            role: e.target.value as FeeSplit['role'],
                          })
                        }
                        style={{
                          padding: '6px 8px',
                          borderRadius: 6,
                          border: '1px solid var(--dm-line)',
                          background: 'var(--dm-paper)',
                          fontSize: 12.5,
                        }}
                      >
                        <option value="EXECUTADO">A cargo do Executado</option>
                        <option value="EXEQUENTE">A cargo do Exequente</option>
                        <option value="TERCEIRO">Terceiro / Solidário</option>
                      </select>
                      <input
                        value={sp.partyName}
                        onChange={(e) => updateSplit(fee, sp.id, { partyName: e.target.value })}
                        placeholder="Identificação da parte / advogado"
                        style={{
                          padding: '6px 8px',
                          borderRadius: 6,
                          border: '1px solid var(--dm-line)',
                          background: 'var(--dm-paper)',
                          fontSize: 12.5,
                        }}
                      />
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max="100"
                        value={sp.sharePercent}
                        onChange={(e) =>
                          updateSplit(fee, sp.id, {
                            sharePercent: Number(e.target.value) || 0,
                          })
                        }
                        style={{
                          padding: '6px 8px',
                          borderRadius: 6,
                          border: '1px solid var(--dm-line)',
                          background: 'var(--dm-paper)',
                          textAlign: 'right',
                        }}
                        title="Percentual de rateio (%)"
                      />
                      <span className="num money">
                        {spRes ? formatBRL(spRes.amount) : 'R$ 0,00'}
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost btn-danger"
                        disabled={fee.splits.length <= 1}
                        onClick={() => removeSplit(fee, sp.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
};
