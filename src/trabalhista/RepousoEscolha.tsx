import React from 'react';
import { formatBRL } from '../utils/format';
import type { DivergenciaRepouso } from './resultado';
import type { CriterioRepouso } from './types';

export const CRITERIOS_REPOUSO: Record<CriterioRepouso, string> = {
  PORTARIA: 'Um sexto (Portaria do MTE)',
  CALENDARIO: 'Contagem dos dois repousos',
};

interface Props {
  d: DivergenciaRepouso;
  criterio: CriterioRepouso;
  onChange: (c: CriterioRepouso) => void;
}

/** O reflexo das horas no repouso, com dois repousos por semana, ainda é controvertido: o usuário escolhe. */
export const RepousoEscolha: React.FC<Props> = ({ d, criterio, onChange }) => (
  <div className="notice-box trab-escolha">
    <strong>Repouso semanal desde 16/12/2026: há dois critérios</strong>
    <p>
      A EC nº 141/2026 passou a garantir dois repousos por semana. A Portaria MTE nº 2.041/2026 (art. 11, § 7º) fixa em um sexto o
      reflexo das horas extras nos dois, juntos. A outra leitura conta cada repouso e cada feriado, como se fazia antes (Lei nº
      605/1949 e Súmula 172 do TST), e dá um valor maior. Não localizamos decisão dos tribunais que resolva a questão.
    </p>
    <fieldset className="no-print">
      <legend>Qual usar neste cálculo?</legend>
      {(['PORTARIA', 'CALENDARIO'] as const).map((c) => (
        <label key={c} className={c === criterio ? 'ativo' : undefined}>
          <input type="radio" name="repouso" checked={c === criterio} onChange={() => onChange(c)} />
          <span>
            {CRITERIOS_REPOUSO[c]}
            <b>{formatBRL(c === 'PORTARIA' ? d.totalPortaria : d.totalCalendario)}</b>
          </span>
        </label>
      ))}
    </fieldset>
    <p>
      Usado neste cálculo: <strong>{CRITERIOS_REPOUSO[criterio]}</strong>. O arquivo .PJC leva os valores já apurados por ele.
    </p>
  </div>
);
