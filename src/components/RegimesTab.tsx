import React, { useMemo } from 'react';
import { NumberField } from './NumberField';
import { Copy, Plus, Star, Trash2 } from 'lucide-react';
import type {
  CustomSeries,
  IndicesDatabase,
  InterestCapitalization,
  InterestStartMode,
  ProRataMode,
  RegimePeriod,
  UpdateRegime,
} from '../types/calculator';
import { PRESET_REGIMES, blankPeriod, cloneRegime } from '../engine/presets';
import { makeSeriesContext } from '../engine/series';
import { SeriesSelect } from './SeriesSelect';
import { CustomSeriesPanel } from './CustomSeriesPanel';
import { RegimeHelper } from './RegimeHelper';
import { FazendaRegimePanel } from './FazendaRegimePanel';
import { TrabalhistaRegimePanel } from './TrabalhistaRegimePanel';

interface Props {
  /** Data do ajuizamento informada na aba 1 */
  filingDate: string;
  regimes: UpdateRegime[];
  defaultRegimeId: string;
  onChange: (regimes: UpdateRegime[], defaultRegimeId: string) => void;
  db: IndicesDatabase | null;
  customSeries: CustomSeries[];
  onChangeCustomSeries: (next: CustomSeries[]) => void;
}

const CORRECTION_LEADING = [
  { value: 'NONE', label: 'Sem correção monetária' },
  { value: 'FIXED', label: 'Taxa fixa informada (pactuada / determinada no título)' },
];

const INTEREST_LEADING = [
  { value: 'NONE', label: 'Sem juros' },
  { value: 'FIXED_MONTHLY', label: 'Taxa fixa (% ao mês)' },
  { value: 'FIXED_ANNUAL', label: 'Taxa fixa (% ao ano)' },
];

export const RegimesTab: React.FC<Props> = ({
  filingDate,
  regimes,
  defaultRegimeId,
  onChange,
  db,
  customSeries,
  onChangeCustomSeries,
}) => {
  const ctx = useMemo(() => makeSeriesContext(db, customSeries), [db, customSeries]);

  const usedKeys = useMemo(() => {
    const set = new Set<string>();
    for (const r of regimes)
      for (const p of r.periods) {
        set.add(p.correctionIndex);
        set.add(p.interestType);
        if (p.preInterestCorrection) set.add(p.preInterestCorrection);
      }
    return set;
  }, [regimes]);

  const addFromModel = (model: UpdateRegime) => {
    const cloned = cloneRegime(model);
    onChange([...regimes, cloned], defaultRegimeId || cloned.id);
  };

  const addAsDefault = (model: UpdateRegime) => {
    const cloned = cloneRegime(model);
    onChange([...regimes, cloned], cloned.id);
  };

  const addBlankRegime = () => {
    const next: UpdateRegime = {
      id: `reg-${Date.now()}`,
      name: `Regime Personalizado ${regimes.length + 1}`,
      description: '',
      proRataMode: 'FULL_MONTH',
      includeStartMonth: true,
      includeEndMonth: false,
      defaultInterestStart: 'PARCEL_DATE',
      customInterestDate: '',
      periods: [blankPeriod(`per-${Date.now()}`, 'Faixa 1')],
    };
    onChange([...regimes, next], defaultRegimeId || next.id);
  };

  const updateRegime = (id: string, patch: Partial<UpdateRegime>) => {
    onChange(
      regimes.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      defaultRegimeId
    );
  };

  const removeRegime = (id: string) => {
    if (regimes.length <= 1) return;
    const reg = regimes.find((r) => r.id === id);
    if (!window.confirm(`Excluir o regime "${reg?.name}"? Parcelas e verbas vinculadas passarão ao regime padrão.`)) return;
    const remaining = regimes.filter((r) => r.id !== id);
    const nextDefault = defaultRegimeId === id ? remaining[0].id : defaultRegimeId;
    onChange(remaining, nextDefault);
  };

  const duplicateRegime = (reg: UpdateRegime) => {
    const copy = cloneRegime(reg);
    copy.name = `${reg.name} (Cópia)`;
    onChange([...regimes, copy], defaultRegimeId);
  };

  const addPeriod = (regime: UpdateRegime) => {
    const last = regime.periods[regime.periods.length - 1];
    let start = '';
    if (last?.endDate) {
      const d = new Date(`${last.endDate}T12:00:00`);
      d.setDate(d.getDate() + 1);
      start = d.toISOString().slice(0, 10);
    }
    const nextPeriod = blankPeriod(
      `per-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      `Faixa ${regime.periods.length + 1}`,
      start
    );
    updateRegime(regime.id, { periods: [...regime.periods, nextPeriod] });
  };

  const updatePeriod = (regime: UpdateRegime, periodId: string, patch: Partial<RegimePeriod>) => {
    const updated = regime.periods.map((p) => {
      if (p.id !== periodId) return p;
      const merged = { ...p, ...patch };
      // SELIC englobada: vedada cumulação com outro índice ou juros na mesma faixa
      if (patch.correctionIndex === 'SELIC') merged.interestType = 'SELIC';
      else if (patch.interestType === 'SELIC') merged.correctionIndex = 'SELIC';
      else if (patch.correctionIndex && p.correctionIndex === 'SELIC' && merged.interestType === 'SELIC')
        merged.interestType = 'NONE';
      else if (patch.interestType && p.interestType === 'SELIC' && merged.correctionIndex === 'SELIC')
        merged.correctionIndex = 'NONE';
      return merged;
    });
    updateRegime(regime.id, { periods: updated });
  };

  const movePeriod = (regime: UpdateRegime, idx: number, dir: -1 | 1) => {
    const arr = [...regime.periods];
    const j = idx + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[idx], arr[j]] = [arr[j], arr[idx]];
    updateRegime(regime.id, { periods: arr });
  };

  const removePeriod = (regime: UpdateRegime, periodId: string) => {
    if (regime.periods.length <= 1) return;
    updateRegime(regime.id, { periods: regime.periods.filter((p) => p.id !== periodId) });
  };

  return (
    <div>
      <div className="section-header">
        <div>
          <h2 className="section-title">Regimes de Correção Monetária e Juros</h2>
          <p className="section-subtitle">
            Parta de um modelo pronto ou monte o regime do zero: qualquer índice oficial (série
            histórica completa), taxa fixa ou série personalizada, como correção ou como juros, em
            quantas faixas temporais forem necessárias.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={addBlankRegime}>
          <Plus size={15} /> Novo Regime Personalizado
        </button>
      </div>

      <div className="card-tint">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <strong style={{ color: 'var(--dm-ink)' }}>Adicionar a partir de modelos prontos:</strong>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {PRESET_REGIMES.map((p) => (
              <button key={p.id} type="button" className="btn btn-sm" onClick={() => addFromModel(p)} title={p.description}>
                <Plus size={13} /> {p.name.split('(')[0].trim()}
              </button>
            ))}
          </div>
        </div>
      </div>

      <RegimeHelper onUse={addAsDefault} />

      <TrabalhistaRegimePanel filingDate={filingDate} onUse={addAsDefault} />

      <FazendaRegimePanel onAdd={addFromModel} />

      <CustomSeriesPanel series={customSeries} db={db} usedKeys={usedKeys} onChange={onChangeCustomSeries} />

      {regimes.map((regime) => {
        const isDefault = regime.id === defaultRegimeId;
        return (
          <div key={regime.id} className="card">
            <div className="card-title">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span>{regime.name}</span>
                {isDefault && <span className="pill pill-accent">Padrão</span>}
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                {!isDefault && (
                  <button type="button" className="btn btn-sm" onClick={() => onChange(regimes, regime.id)}>
                    <Star size={13} /> Definir como padrão
                  </button>
                )}
                <button type="button" className="btn btn-sm" onClick={() => duplicateRegime(regime)} title="Duplicar regime">
                  <Copy size={13} /> Duplicar
                </button>
                {regimes.length > 1 && (
                  <button type="button" className="btn btn-sm btn-danger" onClick={() => removeRegime(regime.id)} title="Excluir regime">
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            </div>

            <div className="grid-4" style={{ marginBottom: 12 }}>
              <div className="field" style={{ gridColumn: 'span 2' }}>
                <label>Nome do Regime</label>
                <input value={regime.name} onChange={(e) => updateRegime(regime.id, { name: e.target.value })} />
              </div>
              <div className="field">
                <label>Termo Inicial dos Juros</label>
                <select
                  value={regime.defaultInterestStart}
                  onChange={(e) => updateRegime(regime.id, { defaultInterestStart: e.target.value as InterestStartMode })}
                >
                  <option value="PARCEL_DATE">Data da própria parcela (Súm. 54 STJ / venc.)</option>
                  <option value="CITACAO">Data da Citação</option>
                  <option value="AJUIZAMENTO">Data do Ajuizamento</option>
                  <option value="TRANSITO">Trânsito em Julgado</option>
                  <option value="CUSTOM">Data fixa customizada</option>
                </select>
              </div>
              <div className="field">
                <label>Critério de Apuração Mensal</label>
                <select
                  value={regime.proRataMode}
                  onChange={(e) => updateRegime(regime.id, { proRataMode: e.target.value as ProRataMode })}
                >
                  <option value="FULL_MONTH">Mês cheio (tabelas dos tribunais)</option>
                  <option value="PRO_RATA_DIE">Pro rata die (fração de dias)</option>
                </select>
              </div>
              {regime.defaultInterestStart === 'CUSTOM' && (
                <div className="field">
                  <label>Data Fixa de Início dos Juros</label>
                  <input
                    type="date"
                    value={regime.customInterestDate}
                    onChange={(e) => updateRegime(regime.id, { customInterestDate: e.target.value })}
                  />
                </div>
              )}
              <div className="field" style={{ gridColumn: 'span 2' }}>
                <label>Fundamento / descrição (sai no demonstrativo)</label>
                <input
                  value={regime.description}
                  onChange={(e) => updateRegime(regime.id, { description: e.target.value })}
                  placeholder="Ex.: Critérios fixados no acórdão de fls. ..."
                />
              </div>
            </div>

            {regime.proRataMode === 'FULL_MONTH' && (
              <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginBottom: 12 }}>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={regime.includeStartMonth ?? true}
                    onChange={(e) => updateRegime(regime.id, { includeStartMonth: e.target.checked })}
                  />
                  <span>Aplicar o índice do mês da parcela</span>
                </label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={regime.includeEndMonth ?? false}
                    onChange={(e) => updateRegime(regime.id, { includeEndMonth: e.target.checked })}
                  />
                  <span>Aplicar o índice do mês da data-base</span>
                </label>
              </div>
            )}

            <div style={{ borderTop: '1px solid var(--dm-line)', paddingTop: 14, marginTop: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <strong style={{ fontSize: 12.5, color: 'var(--dm-ink)' }}>
                  Faixas Temporais ({regime.periods.length}) – aplicação sequencial
                </strong>
                <button type="button" className="btn btn-sm" onClick={() => addPeriod(regime)}>
                  <Plus size={13} /> Adicionar faixa temporal
                </button>
              </div>

              {regime.periods.map((period, idx) => (
                <PeriodEditor
                  key={period.id}
                  period={period}
                  idx={idx}
                  total={regime.periods.length}
                  ctx={ctx}
                  onPatch={(patch) => updatePeriod(regime, period.id, patch)}
                  onRemove={() => removePeriod(regime, period.id)}
                  onMove={(dir) => movePeriod(regime, idx, dir)}
                />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
};

const PeriodEditor: React.FC<{
  period: RegimePeriod;
  idx: number;
  total: number;
  ctx: ReturnType<typeof makeSeriesContext>;
  onPatch: (patch: Partial<RegimePeriod>) => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
}> = ({ period, idx, total, ctx, onPatch, onRemove, onMove }) => {
  const isSelic = period.correctionIndex === 'SELIC' || period.interestType === 'SELIC';
  const fixedInterest = period.interestType === 'FIXED_MONTHLY' || period.interestType === 'FIXED_ANNUAL';
  const seriesInterest = !isSelic && !fixedInterest && period.interestType !== 'NONE';
  return (
    <div style={{ background: 'var(--dm-paper-tint)', border: '1px solid var(--dm-line)', borderRadius: 8, padding: 14, marginBottom: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8 }}>
        <span className="pill">Faixa {idx + 1}</span>
        <div style={{ display: 'flex', gap: 6 }}>
          {total > 1 && (
            <>
              <button type="button" className="btn btn-sm btn-ghost" disabled={idx === 0} onClick={() => onMove(-1)} title="Mover para cima">↑</button>
              <button type="button" className="btn btn-sm btn-ghost" disabled={idx === total - 1} onClick={() => onMove(1)} title="Mover para baixo">↓</button>
              <button type="button" className="btn btn-sm btn-danger" onClick={onRemove}>
                <Trash2 size={13} /> Remover faixa
              </button>
            </>
          )}
        </div>
      </div>

      <div className="grid-4">
        <div className="field">
          <label>Descrição da Faixa</label>
          <input value={period.label} onChange={(e) => onPatch({ label: e.target.value })} placeholder="Ex.: Vigência Lei 14.905/2024" />
        </div>
        <div className="field">
          <label>Data Inicial (vazio = origem)</label>
          <input type="date" value={period.startDate} onChange={(e) => onPatch({ startDate: e.target.value })} />
        </div>
        <div className="field">
          <label>Data Final (vazio = data-base)</label>
          <input type="date" value={period.endDate} onChange={(e) => onPatch({ endDate: e.target.value })} />
        </div>
        <div className="field">
          <label>Correção Monetária</label>
          <SeriesSelect
            value={period.correctionIndex}
            onChange={(v) => onPatch({ correctionIndex: v })}
            ctx={ctx}
            kinds={['correction', 'selic', 'interest']}
            leading={CORRECTION_LEADING}
          />
        </div>

        {period.correctionIndex === 'FIXED' && (
          <>
            <div className="field">
              <label>Taxa fixa de correção (%)</label>
              <NumberField
                kind="percent"
                value={period.fixedCorrectionRate ?? 0}
                onChange={(v) => onPatch({ fixedCorrectionRate: v })}
              />
            </div>
            <div className="field">
              <label>Periodicidade da taxa</label>
              <select
                value={period.fixedCorrectionUnit || 'MONTHLY'}
                onChange={(e) => onPatch({ fixedCorrectionUnit: e.target.value as 'MONTHLY' | 'ANNUAL' })}
              >
                <option value="MONTHLY">% ao mês</option>
                <option value="ANNUAL">% ao ano (equivalente mensal composta)</option>
              </select>
            </div>
          </>
        )}

        <div className="field">
          <label>Juros Moratórios</label>
          <SeriesSelect
            value={period.interestType}
            onChange={(v) => onPatch({ interestType: v })}
            ctx={ctx}
            kinds={['interest', 'selic', 'correction']}
            leading={INTEREST_LEADING}
          />
        </div>

        {fixedInterest && (
          <div className="field">
            <label>Taxa de Juros ({period.interestType === 'FIXED_MONTHLY' ? '% a.m.' : '% a.a.'})</label>
            <NumberField
              kind="percent"
              value={period.fixedInterestRate}
              onChange={(v) => onPatch({ fixedInterestRate: Math.abs(v) })}
            />
          </div>
        )}

        {seriesInterest && (
          <div className="field">
            <label>Percentual da série aplicado (%)</label>
            <NumberField
              kind="percent"
              value={period.interestPercentOfSeries ?? 100}
              onChange={(v) => onPatch({ interestPercentOfSeries: Math.abs(v) })}
            />
            <span className="field-hint">100 = integral; ex.: 70 para 70% da série.</span>
          </div>
        )}

        {!isSelic && period.interestType !== 'NONE' && (
          <div className="field">
            <label>Capitalização dos juros</label>
            <select
              value={period.interestCapitalization}
              onChange={(e) => onPatch({ interestCapitalization: e.target.value as InterestCapitalization })}
            >
              <option value="SIMPLE">Juros simples (padrão judicial)</option>
              <option value="COMPOUND">Juros compostos (capitalizados)</option>
            </select>
          </div>
        )}

        {!isSelic && (
          <div className="field">
            <label>Juros Compensatórios (% a.m. extra)</label>
            <NumberField
              kind="percent"
              value={period.compensatoryRateMonthly}
              onChange={(v) => onPatch({ compensatoryRateMonthly: Math.abs(v) })}
            />
          </div>
        )}

        {isSelic && (
          <>
            <div className="field">
              <label>Antes do termo inicial dos juros, corrigir por</label>
              <SeriesSelect
                value={period.preInterestCorrection || ''}
                onChange={(v) => onPatch({ preInterestCorrection: v })}
                ctx={ctx}
                kinds={['correction']}
                leading={[{ value: '', label: 'SELIC integral desde a parcela' }]}
              />
            </div>
            <div className="field">
              <label>Acumulação da SELIC</label>
              <select
                value={period.selicAccumulation || 'SIMPLE'}
                onChange={(e) => onPatch({ selicAccumulation: e.target.value as 'SIMPLE' | 'COMPOUND' })}
              >
                <option value="SIMPLE">Simples – soma das taxas mensais (praxe judicial)</option>
                <option value="COMPOUND">Composta – produto das taxas mensais</option>
              </select>
            </div>
            <div className="field">
              <label>Base de incidência da SELIC</label>
              <select
                value={period.selicBase || 'PRINCIPAL'}
                onChange={(e) => onPatch({ selicBase: e.target.value as 'PRINCIPAL' | 'CONSOLIDATED' })}
              >
                <option value="PRINCIPAL">Principal corrigido</option>
                <option value="CONSOLIDATED">Valor consolidado (principal + juros das faixas anteriores)</option>
              </select>
            </div>
          </>
        )}
      </div>

      <div style={{ marginTop: 10, display: 'flex', gap: 18, flexWrap: 'wrap' }}>
        {!isSelic && period.correctionIndex !== 'NONE' && (
          <label className="checkbox-row">
            <input type="checkbox" checked={period.ignoreDeflation} onChange={(e) => onPatch({ ignoreDeflation: e.target.checked })} />
            <span>Zerar meses com índice negativo (não aplicar deflação)</span>
          </label>
        )}
        {!isSelic && (
          <label className="checkbox-row" title="Compara, no intervalo da faixa, correção + juros acumulados com a SELIC acumulada; se superarem, aplica-se a SELIC (EC 136/2025).">
            <input type="checkbox" checked={!!period.capBySelic} onChange={(e) => onPatch({ capBySelic: e.target.checked, capSelicBase: e.target.checked ? 'CONSOLIDATED' : undefined })} />
            <span>Limitar à SELIC do período (o que for menor – EC 136/2025)</span>
          </label>
        )}
        {!isSelic && period.capBySelic && (
          <label className="checkbox-row">
            <span>SELIC do teto sobre</span>
            <select
              value={period.capSelicBase ?? ''}
              onChange={(e) => onPatch({ capSelicBase: e.target.value as RegimePeriod['capSelicBase'] })}
            >
              {!period.capSelicBase && (
                <option value="" disabled>
                  A base da faixa anterior (cálculo antigo)
                </option>
              )}
              <option value="CONSOLIDATED">Principal e juros anteriores (Res. CJF 983/2026)</option>
              <option value="PRINCIPAL">Só o principal (Prov. CNJ 207/2025)</option>
            </select>
          </label>
        )}
        {!isSelic && period.capBySelic && (
          <span className="field-hint">
            Contra a Fazenda Pública, este critério vale a partir da expedição do precatório ou da RPV. Antes
            dela, o índice está em aberto no STF (Tema 1.484).
          </span>
        )}
        {isSelic && (
          <span className="field-hint">
            SELIC englobada: correção e juros pela mesma taxa nesta faixa, sem cumulação com outro índice.
          </span>
        )}
      </div>
    </div>
  );
};
