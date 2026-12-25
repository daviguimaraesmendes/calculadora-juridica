import React from 'react';
import { formatBRL, formatYMBR } from '../utils/format';
import type { DivergenciaTaxaLegal } from './resultado';
import type { FonteTaxaLegal } from './types';

const pct = (v: number) => `${v.toLocaleString('pt-BR', { minimumFractionDigits: 6 })}%`;

export const FONTES: Record<FonteTaxaLegal, string> = {
  BCB: 'Taxa oficial (Banco Central)',
  PJECALC: 'Tabela dos tribunais (PJe-Calc)',
};

interface Props {
  d: DivergenciaTaxaLegal;
  fonte: FonteTaxaLegal;
  onChange: (f: FonteTaxaLegal) => void;
}

export const TaxaLegalEscolha: React.FC<Props> = ({ d, fonte, onChange }) => (
  <div className="notice-box trab-escolha">
    <strong>A tabela dos tribunais difere da taxa oficial</strong>
    {d.meses.map((m) => (
      <p key={m.ym}>
        Taxa Legal de {formatYMBR(m.ym)}: o Banco Central publica {pct(m.bcb)} e a tabela do PJe-Calc traz {pct(m.pjecalc)}. Não
        localizamos ato oficial que explique a diferença.
      </p>
    ))}
    <fieldset className="no-print">
      <legend>Qual usar neste cálculo?</legend>
      {(['PJECALC', 'BCB'] as const).map((f) => (
        <label key={f} className={f === fonte ? 'ativo' : undefined}>
          <input type="radio" name="taxa-legal" checked={f === fonte} onChange={() => onChange(f)} />
          <span>
            {FONTES[f]}
            <b>{formatBRL(f === 'BCB' ? d.totalBcb : d.totalPjecalc)}</b>
          </span>
        </label>
      ))}
    </fieldset>
    <p>
      Usada neste cálculo: <strong>{FONTES[fonte]}</strong>.{' '}
      {fonte === 'BCB'
        ? 'O arquivo .PJC não leva a escolha: ao liquidar, o PJe-Calc aplica a tabela dele, e o total sairá diferente deste.'
        : 'O total acompanha o do PJe-Calc, mas não segue a taxa oficial nesse mês.'}
    </p>
  </div>
);
