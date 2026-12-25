import React, { useState } from 'react';
import { Check, HelpCircle } from 'lucide-react';
import type { InterestStartMode, UpdateRegime } from '../types/calculator';
import { perguntaJuros, sugerirRegime, type CriterioTitulo, type OrigemCredito } from '../engine/regimeHelper';

const CRITERIOS: Array<{ value: CriterioTitulo; label: string }> = [
  { value: 'NAO_FIXOU', label: 'Não fixou índice nem juros, ou manda aplicar “a taxa legal”' },
  { value: 'INPC_1', label: 'INPC (ou tabela do tribunal com INPC) e juros de 1% ao mês' },
  { value: 'IPCAE_1', label: 'IPCA-E e juros de 1% ao mês' },
  { value: 'IGPM_1', label: 'Contrato com IGP-M e juros de 1% ao mês' },
  { value: 'SO_SELIC', label: 'Só a SELIC, do começo ao fim' },
  { value: 'SO_CORRECAO', label: 'Só correção, sem juros (custas e reembolsos)' },
];

const ORIGENS: Array<{ value: OrigemCredito; label: string }> = [
  { value: 'CONTRATO', label: 'Contrato, sem data certa para pagar' },
  { value: 'VENCIMENTO', label: 'Dívida com valor e vencimento certos (boleto, aluguel, cheque)' },
  { value: 'ATO_ILICITO', label: 'Ato ilícito sem contrato (acidente, negativação por dívida inexistente)' },
  { value: 'TITULO', label: 'A decisão já diz a data dos juros' },
];

const MARCOS: Array<{ value: InterestStartMode; label: string }> = [
  { value: 'CITACAO', label: 'Data da citação' },
  { value: 'PARCEL_DATE', label: 'Data da própria parcela' },
  { value: 'AJUIZAMENTO', label: 'Data do ajuizamento' },
  { value: 'TRANSITO', label: 'Trânsito em julgado' },
];

/** Três perguntas para quem não sabe qual modelo de correção e juros usar. */
export const RegimeHelper: React.FC<{ onUse: (regime: UpdateRegime) => void }> = ({ onUse }) => {
  const [criterio, setCriterio] = useState<CriterioTitulo>('NAO_FIXOU');
  const [origem, setOrigem] = useState<OrigemCredito>('CONTRATO');
  const [marcoTitulo, setMarcoTitulo] = useState<InterestStartMode>('CITACAO');
  const [adicionado, setAdicionado] = useState('');
  const sugestao = sugerirRegime({ criterio, origem, marcoTitulo });
  const mudar = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setAdicionado('');
  };

  return (
    <details className="card-tint regime-helper">
      <summary>
        <HelpCircle size={15} /> Não sei qual modelo usar
      </summary>
      <p className="field-hint" style={{ margin: '8px 0 12px' }}>
        Vale primeiro o que está na decisão ou no contrato. Verbas de emprego e condenação da União, de estado,
        de município ou de autarquia têm quadro próprio, abaixo: “Crédito trabalhista” e “Condenação contra a
        Fazenda Pública”.
      </p>
      <div className="grid-4">
        <div className="field" style={{ gridColumn: 'span 2' }}>
          <label htmlFor="ajuda-criterio">O que a decisão ou o contrato diz?</label>
          <select
            id="ajuda-criterio"
            value={criterio}
            onChange={(e) => mudar(setCriterio)(e.target.value as CriterioTitulo)}
          >
            {CRITERIOS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
        {perguntaJuros(criterio) && (
          <div className="field" style={{ gridColumn: 'span 2' }}>
            <label htmlFor="ajuda-origem">De onde vem o crédito?</label>
            <select
              id="ajuda-origem"
              value={origem}
              onChange={(e) => mudar(setOrigem)(e.target.value as OrigemCredito)}
            >
              {ORIGENS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
        )}
        {perguntaJuros(criterio) && origem === 'TITULO' && (
          <div className="field" style={{ gridColumn: 'span 2' }}>
            <label htmlFor="ajuda-marco">Juros desde quando?</label>
            <select
              id="ajuda-marco"
              value={marcoTitulo}
              onChange={(e) => mudar(setMarcoTitulo)(e.target.value as InterestStartMode)}
            >
              {MARCOS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
        )}
      </div>
      <div aria-live="polite" style={{ margin: '12px 0' }}>
        <strong style={{ color: 'var(--dm-ink)' }}>Sugestão: {sugestao.regime.name}</strong>
        <ul className="regime-helper-motivos">
          {sugestao.motivos.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      </div>
      <button
        type="button"
        className="btn btn-primary btn-sm"
        disabled={!!adicionado}
        onClick={() => {
          onUse(sugestao.regime);
          setAdicionado(sugestao.regime.name);
        }}
      >
        <Check size={13} /> {adicionado ? 'Definido como padrão' : 'Usar como regime padrão'}
      </button>
      {adicionado && (
        <p className="field-hint" style={{ margin: '8px 0 0' }}>
          As próximas parcelas já entram com este regime. Nas que você já lançou, troque o regime na aba 3.
        </p>
      )}
    </details>
  );
};
