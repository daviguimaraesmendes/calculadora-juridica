import React from 'react';
import { groupOptions, listSeriesOptions, type SeriesContext } from '../engine/series';

interface Props {
  value: string;
  onChange: (v: string) => void;
  ctx: SeriesContext;
  kinds: Array<'correction' | 'interest' | 'selic'>;
  /** Opções fixas exibidas antes das séries (ex.: Sem correção, Taxa fixa) */
  leading?: Array<{ value: string; label: string }>;
  style?: React.CSSProperties;
}

export const SeriesSelect: React.FC<Props> = ({ value, onChange, ctx, kinds, leading = [], style }) => {
  const options = listSeriesOptions(ctx, kinds);
  const known = leading.some((o) => o.value === value) || options.some((o) => o.value === value);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} style={style}>
      {leading.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
      {groupOptions(options).map(([group, opts]) => (
        <optgroup key={group} label={group}>
          {opts.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </optgroup>
      ))}
      {!known && value && <option value={value}>{value} (indisponível)</option>}
    </select>
  );
};
