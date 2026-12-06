import React, { useEffect, useRef, useState } from 'react';
import { parseMoney, parsePercent } from '../utils/parse';

type Kind = 'money' | 'percent' | 'integer';

interface Props extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> {
  value: number | null | undefined;
  onChange: (value: number) => void;
  /** money: 2.179,98 · percent: 0,5 / 12,75 · integer: 30 */
  kind?: Kind;
  /** Mostra o campo vazio quando o valor é 0 */
  blankZero?: boolean;
}

function format(v: number | null | undefined, kind: Kind, blankZero: boolean): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '';
  if (blankZero && v === 0) return '';
  if (kind === 'money') return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (kind === 'integer') return String(Math.round(v));
  return v.toLocaleString('pt-BR', { maximumFractionDigits: 8, useGrouping: false });
}

function parse(text: string, kind: Kind): number | null {
  if (kind === 'money') return parseMoney(text);
  if (kind === 'integer') {
    const m = parseMoney(text);
    return m === null ? null : Math.round(m);
  }
  return parsePercent(text);
}

/**
 * Campo numérico no padrão brasileiro: aceita 2.179,98, 2179,98, R$ 2.179,98 e também 2179.98.
 * Substitui <input type="number">, que interpreta o ponto como separador decimal (2.179,98 → 2,17998).
 */
export const NumberField: React.FC<Props> = ({ value, onChange, kind = 'money', blankZero = false, onBlur, onFocus, ...rest }) => {
  const [draft, setDraft] = useState(() => format(value, kind, blankZero));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setDraft(format(value, kind, blankZero));
  }, [value, kind, blankZero]);

  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      value={draft}
      onFocus={(e) => {
        focused.current = true;
        onFocus?.(e);
      }}
      onChange={(e) => {
        const text = e.target.value;
        setDraft(text);
        if (!text.trim()) onChange(0);
        else {
          const v = parse(text, kind);
          if (v !== null) onChange(v);
        }
      }}
      onBlur={(e) => {
        focused.current = false;
        const v = draft.trim() ? parse(draft, kind) : 0;
        setDraft(format(v ?? value, kind, blankZero));
        onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        rest.onKeyDown?.(e);
      }}
    />
  );
};
