import React, { useState } from 'react';
import { Check } from 'lucide-react';
import type { UpdateRegime } from '../types/calculator';
import { buildTrabalhistaRegime } from '../engine/presets';

/** Monta o regime da ADC 58 a partir da data do ajuizamento. */
export const TrabalhistaRegimePanel: React.FC<{
  /** Data informada na aba 1, usada como valor inicial */
  filingDate: string;
  onUse: (regime: UpdateRegime) => void;
}> = ({ filingDate, onUse }) => {
  const [ajuizamento, setAjuizamento] = useState(filingDate);
  const [usado, setUsado] = useState('');
  const valida = /^(19|20)\d{2}-\d{2}-\d{2}$/.test(ajuizamento);

  return (
    <div className="card-tint">
      <strong style={{ color: 'var(--dm-ink)' }}>Crédito trabalhista</strong>
      <p className="field-hint" style={{ margin: '4px 0 12px' }}>
        IPCA-E + TRD antes da ação, SELIC do ajuizamento até 29/08/2024 e IPCA + Taxa Legal desde 30/08/2024
        (STF, ADC 58; TST, SDI-1, E-ED-RR-713-03.2010.5.04.0029). Se a decisão transitada em julgado fixou
        índice e juros de forma expressa, siga a decisão. Empregador que é ente público: use o quadro da
        Fazenda Pública.
      </p>
      <div className="grid-4">
        <div className="field">
          <label htmlFor="trabalhista-ajuizamento">Data do ajuizamento</label>
          <input
            id="trabalhista-ajuizamento"
            type="date"
            value={ajuizamento}
            onChange={(e) => {
              setAjuizamento(e.target.value);
              setUsado('');
            }}
          />
          {!valida && <span className="field-hint">Informe a data para montar o regime.</span>}
        </div>
      </div>
      <details style={{ margin: '10px 0 12px' }}>
        <summary className="field-hint" style={{ cursor: 'pointer' }}>
          Como lançar as verbas e o que ainda é discutido
        </summary>
        <ul className="regime-helper-motivos">
          <li>
            Salário: lance cada mês com a data do dia 1º do mês seguinte ao trabalhado (Súmula 381 do TST). Verbas da
            rescisão: use a data em que deveriam ter sido pagas.
          </li>
          <li>
            A troca de índice é por mês inteiro: no mês do ajuizamento vale o índice da fase judicial se a ação é do
            dia 1º ao dia 15, e o da fase anterior se é do dia 16 em diante.
          </li>
          <li>
            A base dos juros depois de 30/08/2024 não está pacificada. Aqui, a Taxa Legal incide sobre o principal
            corrigido, sem alcançar a SELIC e a TRD já vencidas, que recebem só o IPCA. Se a diferença for
            relevante, apresente cálculo alternativo.
          </li>
          <li>Contribuições previdenciárias e imposto de renda não são calculados por este regime.</li>
        </ul>
      </details>
      <button
        type="button"
        className="btn btn-primary btn-sm"
        disabled={!valida || !!usado}
        onClick={() => {
          onUse(buildTrabalhistaRegime(ajuizamento));
          setUsado(ajuizamento);
        }}
      >
        <Check size={13} /> {usado ? 'Definido como padrão' : 'Usar como regime padrão'}
      </button>
      {usado && (
        <p className="field-hint" style={{ margin: '8px 0 0' }}>
          As próximas parcelas já entram com este regime. Nas que você já lançou, troque o regime na aba 3.
        </p>
      )}
    </div>
  );
};
