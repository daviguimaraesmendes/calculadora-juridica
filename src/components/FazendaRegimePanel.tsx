import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import type { UpdateRegime } from '../types/calculator';
import {
  buildFazendaRegime,
  EC136_INICIO,
  type FazendaCriterioPrevio,
  type FazendaDevedor,
  type FazendaOptions,
} from '../engine/presets';

/** Devedor ainda sem definição: null (a IA não identificou). */
export interface FazendaFieldsValue extends Omit<FazendaOptions, 'devedor'> {
  devedor: FazendaDevedor | null;
}

/** Campos que definem o regime, usados aqui e na revisão do preenchimento com IA. */
export const FazendaRegimeFields: React.FC<{
  value: FazendaFieldsValue;
  onChange: (value: FazendaFieldsValue) => void;
  idPrefix: string;
}> = ({ value, onChange, idPrefix }) => {
  const { devedor, expedicao, criterioPrevio } = value;
  const semFasePrevia = !!devedor && !!expedicao && expedicao <= EC136_INICIO[devedor];

  return (
    <div className="grid-4">
      <div className="field">
        <label htmlFor={`${idPrefix}-devedor`}>Devedor</label>
        <select
          id={`${idPrefix}-devedor`}
          value={devedor ?? ''}
          onChange={(e) => onChange({ ...value, devedor: e.target.value as FazendaDevedor })}
        >
          {!devedor && (
            <option value="" disabled>
              Escolha…
            </option>
          )}
          <option value="UNIAO">União</option>
          <option value="ESTADO_MUNICIPIO">Estado, Distrito Federal ou Município</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${idPrefix}-expedicao`}>Expedição do precatório ou RPV</label>
        <input
          id={`${idPrefix}-expedicao`}
          type="date"
          value={expedicao}
          onChange={(e) => onChange({ ...value, expedicao: e.target.value })}
        />
        <span className="field-hint">Deixe em branco se ainda não foi expedido.</span>
      </div>
      <div className="field" style={{ gridColumn: 'span 2' }}>
        <label htmlFor={`${idPrefix}-criterio`}>Critério antes da expedição (Tema 1.484)</label>
        <select
          id={`${idPrefix}-criterio`}
          value={criterioPrevio}
          disabled={semFasePrevia}
          onChange={(e) => onChange({ ...value, criterioPrevio: e.target.value as FazendaCriterioPrevio })}
        >
          <option value="SELIC">SELIC mantida (EC 113/2021)</option>
          <option value="LEGISLACAO">IPCA-E + juros da poupança (legislação ordinária)</option>
          <option value="EC136">IPCA + 2% a.a. com teto pela SELIC (extensão da EC 136/2025)</option>
        </select>
        {semFasePrevia && (
          <span className="field-hint">Expedido antes do início da EC 136/2025: não há fase em aberto.</span>
        )}
      </div>
    </div>
  );
};

/** Monta o regime da Fazenda Pública a partir do devedor e da expedição do requisitório. */
export const FazendaRegimePanel: React.FC<{ onAdd: (regime: UpdateRegime) => void }> = ({ onAdd }) => {
  const [options, setOptions] = useState<FazendaFieldsValue>({
    devedor: 'UNIAO',
    expedicao: '',
    criterioPrevio: 'SELIC',
  });
  const { devedor } = options;

  return (
    <div className="card-tint">
      <strong style={{ color: 'var(--dm-ink)' }}>Condenação contra a Fazenda Pública</strong>
      <p className="field-hint" style={{ margin: '4px 0 12px' }}>
        IPCA + 2% a.a. com teto pela SELIC (EC 136/2025) só vale depois da expedição do precatório ou da
        RPV. O índice anterior à expedição está no STF (Tema 1.484), sem julgamento: siga o título
        executivo e, se a diferença for relevante, apresente cálculo alternativo.
      </p>
      <FazendaRegimeFields value={options} onChange={setOptions} idPrefix="fazenda" />
      <p className="field-hint" style={{ margin: '10px 0 12px' }}>
        Crédito tributário segue só a SELIC. No prazo constitucional de pagamento do precatório (art. 100, §
        5º, da CF) incide apenas a correção: divida a faixa e deixe esse intervalo sem juros.
      </p>
      <button
        type="button"
        className="btn btn-primary btn-sm"
        disabled={!devedor}
        onClick={() => devedor && onAdd(buildFazendaRegime({ ...options, devedor }))}
      >
        <Plus size={13} /> Adicionar regime da Fazenda Pública
      </button>
    </div>
  );
};
