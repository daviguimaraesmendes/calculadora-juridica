import React from 'react';
import { Landmark, Sparkles } from 'lucide-react';
import type { FazendaPublicaInfo, RraResult } from '../types/calculator';
import { formatRraMonths } from '../engine/calculator';
import { NumberField } from './NumberField';

interface Props {
  value: FazendaPublicaInfo;
  rra: RraResult;
  baseDate: string;
  onChange: (next: FazendaPublicaInfo) => void;
  idPrefix?: string;
}

export const FazendaPublicaPanel: React.FC<Props> = ({
  value,
  rra,
  baseDate,
  onChange,
  idPrefix = 'fp',
}) => {
  const update = (patch: Partial<FazendaPublicaInfo>) => {
    const next: FazendaPublicaInfo = { ...value, ...patch };
    if (patch.recolhimentoIR === false) {
      next.tributacaoRRA = false;
    } else if (patch.tributacaoRRA === true) {
      next.recolhimentoIR = true;
    }
    onChange(next);
  };

  const handleNaturezaChange = (naturezaVerba: 'REMUNERATORIA' | 'INDENIZATORIA') => {
    if (naturezaVerba === value.naturezaVerba) return;
    if (naturezaVerba === 'INDENIZATORIA') {
      onChange({
        ...value,
        naturezaVerba: 'INDENIZATORIA',
        recolhimentoIR: false,
        tributacaoRRA: false,
      });
    } else {
      onChange({
        ...value,
        naturezaVerba: 'REMUNERATORIA',
        recolhimentoIR: true,
        tributacaoRRA: true,
      });
    }
  };

  const isRraActive = value.recolhimentoIR && value.tributacaoRRA;
  const baseYear = baseDate && /^\d{4}-/.test(baseDate) ? baseDate.slice(0, 4) : '';

  const summaryBadge = [
    value.naturezaVerba === 'INDENIZATORIA' ? 'Indenizatória' : 'Remuneratória',
    value.alimentar ? 'Alimentar' : 'Comum',
    !value.recolhimentoIR
      ? 'Sem IR'
      : isRraActive
        ? `RRA: ${formatRraMonths(rra.effectiveMonths)}`
        : 'Com IR (sem RRA)',
  ].join(' · ');

  return (
    <div className={`card fazenda-card${value.enabled ? ' is-enabled' : ''}`}>
      <div className="card-title" style={{ marginBottom: value.enabled ? 14 : 6 }}>
        <label className="checkbox-row" htmlFor={`${idPrefix}-toggle`} style={{ fontWeight: 700 }}>
          <input
            id={`${idPrefix}-toggle`}
            type="checkbox"
            checked={value.enabled}
            onChange={(e) => update({ enabled: e.target.checked })}
          />
          <Landmark size={15} style={{ color: 'var(--dm-accent)', flexShrink: 0 }} />
          <span>Fazenda Pública – Informações Fiscais e de RRA</span>
        </label>
        {value.enabled && <span className="pill pill-accent">{summaryBadge}</span>}
      </div>

      {!value.enabled ? (
        <p className="field-hint" style={{ margin: 0 }}>
          Opcional. Marque para indicar no cálculo e no demonstrativo a natureza da verba (remuneratória ou
          indenizatória), caráter alimentar, recolhimento de IR, sujeição a RRA e quantidade de meses apurada
          automaticamente pelas parcelas.
        </p>
      ) : (
        <div>
          <div className="grid-4">
            <div className="field">
              <label>a) Natureza da verba</label>
              <div className="seg-group" role="radiogroup" aria-label="Natureza da verba">
                <button
                  id={`${idPrefix}-verba-rem`}
                  type="button"
                  className={`seg-btn${value.naturezaVerba === 'REMUNERATORIA' ? ' active' : ''}`}
                  aria-pressed={value.naturezaVerba === 'REMUNERATORIA'}
                  onClick={() => handleNaturezaChange('REMUNERATORIA')}
                >
                  Remuneratória
                </button>
                <button
                  id={`${idPrefix}-verba-ind`}
                  type="button"
                  className={`seg-btn${value.naturezaVerba === 'INDENIZATORIA' ? ' active' : ''}`}
                  aria-pressed={value.naturezaVerba === 'INDENIZATORIA'}
                  onClick={() => handleNaturezaChange('INDENIZATORIA')}
                >
                  Indenizatória
                </button>
              </div>
            </div>

            <div className="field">
              <label>b) Natureza alimentar</label>
              <div className="seg-group" role="radiogroup" aria-label="Natureza alimentar">
                <button
                  id={`${idPrefix}-alim-sim`}
                  type="button"
                  className={`seg-btn${value.alimentar ? ' active' : ''}`}
                  aria-pressed={value.alimentar}
                  onClick={() => update({ alimentar: true })}
                >
                  Sim (alimentar)
                </button>
                <button
                  id={`${idPrefix}-alim-nao`}
                  type="button"
                  className={`seg-btn${!value.alimentar ? ' active' : ''}`}
                  aria-pressed={!value.alimentar}
                  onClick={() => update({ alimentar: false })}
                >
                  Não (comum)
                </button>
              </div>
              <span className="field-hint">Art. 100, § 1º, da CF/1988.</span>
            </div>

            <div className="field">
              <label>c) Há recolhimento de IR?</label>
              <div className="seg-group" role="radiogroup" aria-label="Recolhimento de Imposto de Renda">
                <button
                  id={`${idPrefix}-ir-sim`}
                  type="button"
                  className={`seg-btn${value.recolhimentoIR ? ' active' : ''}`}
                  aria-pressed={value.recolhimentoIR}
                  onClick={() => update({ recolhimentoIR: true })}
                >
                  Sim
                </button>
                <button
                  id={`${idPrefix}-ir-nao`}
                  type="button"
                  className={`seg-btn${!value.recolhimentoIR ? ' active' : ''}`}
                  aria-pressed={!value.recolhimentoIR}
                  onClick={() => update({ recolhimentoIR: false })}
                >
                  Não
                </button>
              </div>
            </div>

            <div className="field">
              <label>d) Sujeito à tributação por RRA?</label>
              <div className="seg-group" role="radiogroup" aria-label="Sujeito à tributação por RRA">
                <button
                  id={`${idPrefix}-rra-sim`}
                  type="button"
                  className={`seg-btn${isRraActive ? ' active' : ''}`}
                  aria-pressed={isRraActive}
                  onClick={() => update({ recolhimentoIR: true, tributacaoRRA: true })}
                >
                  Sim
                </button>
                <button
                  id={`${idPrefix}-rra-nao`}
                  type="button"
                  className={`seg-btn${!isRraActive ? ' active' : ''}`}
                  aria-pressed={!isRraActive}
                  onClick={() => update({ tributacaoRRA: false })}
                >
                  Não
                </button>
              </div>
              <span className="field-hint">Art. 12-A da Lei nº 7.713/1988.</span>
            </div>
          </div>

          {isRraActive && (
            <div className="rra-months-box">
              <div className="rra-months-main">
                <div>
                  <div className="rra-months-label">e) Quantidade de meses (RRA)</div>
                  <div className="rra-months-value-row">
                    <span className="rra-months-number">{formatRraMonths(rra.effectiveMonths)}</span>
                    {value.rraMesesModo === 'AUTO' && (
                      <span className="pill">
                        <Sparkles size={11} style={{ verticalAlign: -1, marginRight: 4 }} />
                        Cálculo automático
                      </span>
                    )}
                  </div>
                  <div className="field-hint" style={{ marginTop: 4 }}>
                    {value.rraMesesModo === 'AUTO' ? (
                      rra.autoMonths > 0 ? (
                        <>
                          Apurado pelas competências distintas das parcelas lançadas (
                          {rra.detail.replace(/^apuração automática pelas parcelas:\s*/i, '')}). Abatimentos,
                          custas/ressarcimentos e danos morais não entram na contagem; parcelas de 13º somam 1
                          competência por ano.
                        </>
                      ) : (
                        <>
                          Nenhuma competência tributável apurada até o momento. Lance as parcelas na aba{' '}
                          <strong>3. Parcelas e Custas</strong> para o cálculo automático ou informe a quantidade
                          manualmente.
                        </>
                      )
                    ) : (
                      <>
                        Quantidade informada manualmente.{' '}
                        {rra.autoMonths > 0 && (
                          <>Pelas parcelas lançadas, a apuração automática encontra {formatRraMonths(rra.autoMonths)}.</>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <div className="rra-months-controls">
                  <div className="seg-group" role="radiogroup" aria-label="Modo de apuração dos meses de RRA">
                    <button
                      id={`${idPrefix}-rra-modo-auto`}
                      type="button"
                      className={`seg-btn${value.rraMesesModo === 'AUTO' ? ' active' : ''}`}
                      aria-pressed={value.rraMesesModo === 'AUTO'}
                      onClick={() => update({ rraMesesModo: 'AUTO' })}
                    >
                      Automático ({formatRraMonths(rra.autoMonths)})
                    </button>
                    <button
                      id={`${idPrefix}-rra-modo-manual`}
                      type="button"
                      className={`seg-btn${value.rraMesesModo === 'MANUAL' ? ' active' : ''}`}
                      aria-pressed={value.rraMesesModo === 'MANUAL'}
                      onClick={() =>
                        update({
                          rraMesesModo: 'MANUAL',
                          rraMesesManual:
                            value.rraMesesManual > 0 ? value.rraMesesManual : rra.autoMonths,
                        })
                      }
                    >
                      Manual
                    </button>
                  </div>

                  {value.rraMesesModo === 'MANUAL' && (
                    <div className="field" style={{ minWidth: 150 }}>
                      <label htmlFor={`${idPrefix}-rra-manual-input`}>Número de meses</label>
                      <NumberField
                        id={`${idPrefix}-rra-manual-input`}
                        kind="percent"
                        value={value.rraMesesManual}
                        onChange={(v) => update({ rraMesesManual: Math.max(0, v) })}
                        placeholder="Ex.: 24"
                      />
                    </div>
                  )}
                </div>
              </div>

              {value.rraMesesModo === 'AUTO' && baseYear && (rra.currentYearMonths > 0 || value.rraApenasAnosAnteriores) && (
                <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px dashed var(--dm-line)' }}>
                  <label className="checkbox-row" htmlFor={`${idPrefix}-rra-prior-years`}>
                    <input
                      id={`${idPrefix}-rra-prior-years`}
                      type="checkbox"
                      checked={!!value.rraApenasAnosAnteriores}
                      onChange={(e) => update({ rraApenasAnosAnteriores: e.target.checked })}
                    />
                    <span>
                      Considerar apenas competências de anos-calendário anteriores ao ano da data-base ({baseYear})
                      {rra.currentYearMonths > 0
                        ? ` – exclui ${formatRraMonths(rra.currentYearMonths)} de ${baseYear}`
                        : ''}
                    </span>
                  </label>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
