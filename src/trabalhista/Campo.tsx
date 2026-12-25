import React, { useId } from 'react';
import { InfoTip } from '../components/InfoTip';

interface Props {
  rotulo: string;
  ajuda?: string;
  dica?: string;
  /** Recebe o id que liga o rótulo ao campo */
  children: (id: string) => React.ReactNode;
}

export const Campo: React.FC<Props> = ({ rotulo, ajuda, dica, children }) => {
  const id = useId();
  return (
    <div className="field">
      <div className="trab-label">
        <label htmlFor={id}>{rotulo}</label>
        {ajuda && <InfoTip title={rotulo} text={ajuda} />}
      </div>
      {children(id)}
      {dica && <span className="field-hint">{dica}</span>}
    </div>
  );
};

/** Data que só é gravada quando está completa, para não recalcular com ano pela metade. */
export const CampoData: React.FC<{ id: string; valor: string; onChange: (v: string) => void }> = ({ id, valor, onChange }) => {
  const [texto, setTexto] = React.useState(valor);
  React.useEffect(() => setTexto(valor), [valor]);
  return (
    <input
      id={id}
      type="date"
      min="1995-01-01"
      max="2099-12-31"
      value={texto}
      onChange={(e) => {
        const v = e.target.value;
        setTexto(v);
        if (!v || +v.slice(0, 4) >= 1995) onChange(v);
      }}
    />
  );
};
