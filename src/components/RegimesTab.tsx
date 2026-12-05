import React from 'react';
import { Copy, Plus, Star, Trash2 } from 'lucide-react';
import type {
  CorrectionIndex,
  InterestCapitalization,
  InterestStartMode,
  InterestType,
  ProRataMode,
  RegimePeriod,
  UpdateRegime,
} from '../types/calculator';
import { PRESET_REGIMES, cloneRegime } from '../engine/presets';

interface Props {
  regimes: UpdateRegime[];
  defaultRegimeId: string;
  onChange: (regimes: UpdateRegime[], defaultRegimeId: string) => void;
}

const CORRECTION_OPTIONS: Array<{ value: CorrectionIndex; label: string }> = [
  { value: 'IPCA', label: 'IPCA (IBGE)' },
  { value: 'IPCA_E', label: 'IPCA-E (IBGE)' },
  { value: 'INPC', label: 'INPC (IBGE)' },
  { value: 'IGPM', label: 'IGP-M (FGV)' },
  { value: 'IGPDI', label: 'IGP-DI (FGV)' },
  { value: 'TR', label: 'TR (BCB)' },
  { value: 'SELIC', label: 'SELIC (englobada – correção + juros)' },
  { value: 'NONE', label: 'Sem correção monetária' },
];

const INTEREST_OPTIONS: Array<{ value: InterestType; label: string }> = [
  { value: 'NONE', label: 'Sem juros' },
  { value: 'FIXED_MONTHLY', label: 'Taxa fixa (% ao mês)' },
  { value: 'FIXED_ANNUAL', label: 'Taxa fixa (% ao ano)' },
  { value: 'TAXA_LEGAL', label: 'Taxa Legal – Lei 14.905/2024 (BCB 29543)' },
  { value: 'POUPANCA', label: 'Poupança (BCB 196)' },
  { value: 'SELIC', label: 'SELIC (englobada – sem cumulação)' },
];

export const RegimesTab: React.FC<Props> = ({ regimes, defaultRegimeId, onChange }) => {
  const addFromPreset = (presetId: string) => {
    const found = PRESET_REGIMES.find((p) => p.id === presetId);
    if (!found) return;
    const cloned = cloneRegime(found);
    onChange([...regimes, cloned], defaultRegimeId || cloned.id);
  };

  const addBlankRegime = () => {
    const next: UpdateRegime = {
      id: `reg-${Date.now()}`,
      name: `Regime Personalizado ${regimes.length + 1}`,
      description: '',
      proRataMode: 'FULL_MONTH',
      defaultInterestStart: 'PARCEL_DATE',
      customInterestDate: '',
      periods: [
        {
          id: `per-${Date.now()}`,
          label: 'Faixa 1',
          startDate: '',
          endDate: '',
          correctionIndex: 'IPCA',
          ignoreDeflation: false,
          interestType: 'TAXA_LEGAL',
          fixedInterestRate: 0,
          interestCapitalization: 'SIMPLE',
          compensatoryRateMonthly: 0,
        },
      ],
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
    const nextPeriod: RegimePeriod = {
      id: `per-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      label: `Faixa ${regime.periods.length + 1} (mudança legislativa)`,
      startDate: last?.endDate || '2024-08-30',
      endDate: '',
      correctionIndex: 'IPCA',
      ignoreDeflation: false,
      interestType: 'TAXA_LEGAL',
      fixedInterestRate: 0,
      interestCapitalization: 'SIMPLE',
      compensatoryRateMonthly: 0,
    };
    updateRegime(regime.id, { periods: [...regime.periods, nextPeriod] });
  };

  const updatePeriod = (regime: UpdateRegime, periodId: string, patch: Partial<RegimePeriod>) => {
    const updated = regime.periods.map((p) => {
      if (p.id !== periodId) return p;
      const merged = { ...p, ...patch };
      // Garante coerência anti-bis in idem quando SELIC é selecionada
      if (patch.correctionIndex === 'SELIC') {
        merged.interestType = 'SELIC';
      } else if (patch.interestType === 'SELIC') {
        merged.correctionIndex = 'SELIC';
      } else if (
        patch.correctionIndex &&
        merged.interestType === 'SELIC'
      ) {
        merged.interestType = 'NONE';
      }
      return merged;
    });
    updateRegime(regime.id, { periods: updated });
  };

  const removePeriod = (regime: UpdateRegime, periodId: string) => {
    if (regime.periods.length <= 1) return;
    updateRegime(regime.id, {
      periods: regime.periods.filter((p) => p.id !== periodId),
    });
  };

  return (
    <div>
      <div className="section-header">
        <div>
          <h2 className="section-title">Regimes de Correção Monetária e Juros</h2>
          <p className="section-subtitle">
            Crie quantos regimes precisar para atribuir regras distintas a parcelas diferentes. Cada
            regime aceita múltiplas faixas temporais em sequência (ex.: transição da Lei nº
            14.905/2024 ou EC nº 113/2021).
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={addBlankRegime}>
          <Plus size={15} /> Novo Regime Personalizado
        </button>
      </div>

      <div className="card-tint">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div>
            <strong style={{ color: 'var(--dm-ink)' }}>Adicionar a partir de modelos prontos:</strong>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {PRESET_REGIMES.map((p) => (
              <button
                key={p.id}
                type="button"
                className="btn btn-sm"
                onClick={() => addFromPreset(p.id)}
              >
                <Plus size={13} /> {p.name.split('(')[0].trim()}
              </button>
            ))}
          </div>
        </div>
      </div>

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
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onChange(regimes, regime.id)}
                  >
                    <Star size={13} /> Definir como padrão
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => duplicateRegime(regime)}
                  title="Duplicar regime"
                >
                  <Copy size={13} /> Duplicar
                </button>
                {regimes.length > 1 && (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => removeRegime(regime.id)}
                    title="Excluir regime"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            </div>

            <div className="grid-4" style={{ marginBottom: 16 }}>
              <div className="field" style={{ gridColumn: 'span 2' }}>
                <label>Nome do Regime</label>
                <input
                  value={regime.name}
                  onChange={(e) => updateRegime(regime.id, { name: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Termo Inicial dos Juros</label>
                <select
                  value={regime.defaultInterestStart}
                  onChange={(e) =>
                    updateRegime(regime.id, {
                      defaultInterestStart: e.target.value as InterestStartMode,
                    })
                  }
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
                  onChange={(e) =>
                    updateRegime(regime.id, { proRataMode: e.target.value as ProRataMode })
                  }
                >
                  <option value="FULL_MONTH">Mês cheio (padrão Projefweb/TJ)</option>
                  <option value="PRO_RATA_DIE">Pro rata die (fração de dias)</option>
                </select>
              </div>
            </div>

            {regime.defaultInterestStart === 'CUSTOM' && (
              <div className="grid-4" style={{ marginBottom: 16 }}>
                <div className="field">
                  <label>Data Fixa de Início dos Juros</label>
                  <input
                    type="date"
                    value={regime.customInterestDate}
                    onChange={(e) =>
                      updateRegime(regime.id, { customInterestDate: e.target.value })
                    }
                  />
                </div>
              </div>
            )}

            <div
              style={{
                borderTop: '1px solid var(--dm-line)',
                paddingTop: 14,
                marginTop: 6,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 10,
                }}
              >
                <strong style={{ fontSize: 12.5, color: 'var(--dm-ink)' }}>
                  Faixas Temporais ({regime.periods.length}) – cumulação sequencial de índices
                </strong>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => addPeriod(regime)}
                >
                  <Plus size={13} /> Adicionar faixa temporal
                </button>
              </div>

              {regime.periods.map((period, idx) => {
                const isSelic =
                  period.correctionIndex === 'SELIC' || period.interestType === 'SELIC';
                return (
                  <div
                    key={period.id}
                    style={{
                      background: 'var(--dm-paper-tint)',
                      border: '1px solid var(--dm-line)',
                      borderRadius: 8,
                      padding: 14,
                      marginBottom: 10,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: 10,
                        gap: 8,
                      }}
                    >
                      <span className="pill">Faixa {idx + 1}</span>
                      {regime.periods.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() => removePeriod(regime, period.id)}
                        >
                          <Trash2 size={13} /> Remover faixa
                        </button>
                      )}
                    </div>

                    <div className="grid-4">
                      <div className="field">
                        <label>Descrição da Faixa</label>
                        <input
                          value={period.label}
                          onChange={(e) =>
                            updatePeriod(regime, period.id, { label: e.target.value })
                          }
                          placeholder="Ex.: Vigência Lei 14.905/2024"
                        />
                      </div>
                      <div className="field">
                        <label>Data Inicial (vazio = origem)</label>
                        <input
                          type="date"
                          value={period.startDate}
                          onChange={(e) =>
                            updatePeriod(regime, period.id, { startDate: e.target.value })
                          }
                        />
                      </div>
                      <div className="field">
                        <label>Data Final (vazio = data-base)</label>
                        <input
                          type="date"
                          value={period.endDate}
                          onChange={(e) =>
                            updatePeriod(regime, period.id, { endDate: e.target.value })
                          }
                        />
                      </div>
                      <div className="field">
                        <label>Índice de Correção Monetária</label>
                        <select
                          value={period.correctionIndex}
                          onChange={(e) =>
                            updatePeriod(regime, period.id, {
                              correctionIndex: e.target.value as CorrectionIndex,
                            })
                          }
                        >
                          {CORRECTION_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="field">
                        <label>Juros Moratórios</label>
                        <select
                          value={period.interestType}
                          onChange={(e) =>
                            updatePeriod(regime, period.id, {
                              interestType: e.target.value as InterestType,
                            })
                          }
                        >
                          {INTEREST_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {(period.interestType === 'FIXED_MONTHLY' ||
                        period.interestType === 'FIXED_ANNUAL') && (
                        <div className="field">
                          <label>
                            Taxa de Juros (
                            {period.interestType === 'FIXED_MONTHLY' ? '% a.m.' : '% a.a.'})
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={period.fixedInterestRate}
                            onChange={(e) =>
                              updatePeriod(regime, period.id, {
                                fixedInterestRate: Number(e.target.value) || 0,
                              })
                            }
                          />
                        </div>
                      )}

                      {!isSelic && period.interestType !== 'NONE' && (
                        <div className="field">
                          <label>Capitalização</label>
                          <select
                            value={period.interestCapitalization}
                            onChange={(e) =>
                              updatePeriod(regime, period.id, {
                                interestCapitalization: e.target.value as InterestCapitalization,
                              })
                            }
                          >
                            <option value="SIMPLE">Juros simples (padrão judicial)</option>
                            <option value="COMPOUND">Juros compostos (capitalizados)</option>
                          </select>
                        </div>
                      )}

                      {!isSelic && (
                        <div className="field">
                          <label>Juros Compensatórios (% a.m. extra)</label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={period.compensatoryRateMonthly}
                            onChange={(e) =>
                              updatePeriod(regime, period.id, {
                                compensatoryRateMonthly: Number(e.target.value) || 0,
                              })
                            }
                          />
                        </div>
                      )}
                    </div>

                    <div style={{ marginTop: 10, display: 'flex', gap: 18, flexWrap: 'wrap' }}>
                      {!isSelic && period.correctionIndex !== 'NONE' && (
                        <label className="checkbox-row">
                          <input
                            type="checkbox"
                            checked={period.ignoreDeflation}
                            onChange={(e) =>
                              updatePeriod(regime, period.id, {
                                ignoreDeflation: e.target.checked,
                              })
                            }
                          />
                          <span>Zerar meses com índice negativo (não aplicar deflação)</span>
                        </label>
                      )}
                      {isSelic && (
                        <span className="field-hint">
                          SELIC aplicada isoladamente (acumulação simples mensal BCB 4390), vedada
                          cumulação com outro índice de correção ou juros nesta faixa.
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
};
