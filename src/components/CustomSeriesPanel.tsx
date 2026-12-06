import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Copy, Plus, Trash2 } from 'lucide-react';
import type { CustomSeries, IndicesDatabase } from '../types/calculator';
import { ImportWizard } from './ImportWizard';
import { indexNumbersToRates } from '../engine/importers';
import { parseDateToken, parsePercent } from '../utils/parse';
import { formatYMBR } from '../utils/format';

interface Props {
  series: CustomSeries[];
  db: IndicesDatabase | null;
  usedKeys: Set<string>;
  onChange: (next: CustomSeries[]) => void;
}

function newId() {
  return `cs-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function monthRange(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    if (out.length > 2400) break;
  }
  return out;
}

export const CustomSeriesPanel: React.FC<Props> = ({ series, db, usedKeys, onChange }) => {
  const [openId, setOpenId] = useState<string>('');
  const [copyFrom, setCopyFrom] = useState('IPCA');

  const update = (id: string, patch: Partial<CustomSeries>) =>
    onChange(series.map((s) => (s.id === id ? { ...s, ...patch } : s)));

  const addBlank = () => {
    const s: CustomSeries = { id: newId(), name: `Índice personalizado ${series.length + 1}`, description: '', values: {} };
    onChange([...series, s]);
    setOpenId(s.id);
  };

  const addCopy = () => {
    const src = db?.series?.[copyFrom];
    if (!src) return;
    const s: CustomSeries = {
      id: newId(),
      name: `${db?.meta?.[copyFrom]?.name || copyFrom} – ajustado`,
      description: `Cópia editável da série oficial ${db?.meta?.[copyFrom]?.source || copyFrom}.`,
      values: { ...src },
    };
    onChange([...series, s]);
    setOpenId(s.id);
  };

  const remove = (id: string) => {
    if (usedKeys.has(`custom:${id}`) && !window.confirm('Esta série está em uso em algum regime. Excluir mesmo assim? As faixas que a utilizam passarão a considerar 0%.')) return;
    onChange(series.filter((s) => s.id !== id));
  };

  return (
    <div className="card">
      <div className="card-title">
        <span>Índices e taxas personalizados ({series.length})</span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            value={copyFrom}
            onChange={(e) => setCopyFrom(e.target.value)}
            style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid var(--dm-line)', background: 'var(--dm-paper)', fontSize: 12 }}
          >
            {Object.entries(db?.meta || {}).map(([k, m]) => (
              <option key={k} value={k}>
                {m.name}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-sm" onClick={addCopy} disabled={!db}>
            <Copy size={13} /> Copiar série oficial para editar
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={addBlank}>
            <Plus size={13} /> Nova série em branco
          </button>
        </div>
      </div>
      <p className="field-hint" style={{ marginTop: 0 }}>
        Crie séries mensais próprias para o caso concreto (tabela do tribunal, índice contratual,
        expurgos, taxa pactuada variável) e use-as como índice de correção ou como taxa de juros em
        qualquer faixa. Os valores são variações/taxas mensais em %.
      </p>

      {series.map((s) => (
        <SeriesEditor
          key={s.id}
          s={s}
          open={openId === s.id}
          onToggle={() => setOpenId(openId === s.id ? '' : s.id)}
          onChange={(patch) => update(s.id, patch)}
          onRemove={() => remove(s.id)}
        />
      ))}
    </div>
  );
};

const SeriesEditor: React.FC<{
  s: CustomSeries;
  open: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<CustomSeries>) => void;
  onRemove: () => void;
}> = ({ s, open, onToggle, onChange, onRemove }) => {
  const [mode, setMode] = useState<'TABLE' | 'PASTE' | 'FILL' | 'FILE'>('TABLE');
  const [pasteText, setPasteText] = useState('');
  const [pasteIsIndex, setPasteIsIndex] = useState(false);
  const [fillFrom, setFillFrom] = useState('2020-01');
  const [fillTo, setFillTo] = useState('2026-12');
  const [fillRate, setFillRate] = useState('0,5');
  const [fileIsIndex, setFileIsIndex] = useState(false);
  const [newMonth, setNewMonth] = useState('');

  const months = useMemo(() => Object.keys(s.values).sort(), [s.values]);

  const parsePaste = () => {
    const pts: Array<{ ym: string; value: number }> = [];
    for (const line of pasteText.split(/\r?\n/)) {
      const cols = line.split(/\t|;|\s{2,}/).map((c) => c.trim()).filter(Boolean);
      if (cols.length < 2) continue;
      const d = parseDateToken(cols[0]);
      const v = parsePercent(cols[cols.length - 1]);
      if (d && v !== null) pts.push({ ym: d.slice(0, 7), value: v });
    }
    return pts;
  };
  const pastePts = useMemo(parsePaste, [pasteText]);

  const applyPoints = (pts: Array<{ ym: string; value: number }>, isIndex: boolean) => {
    const vals = isIndex ? indexNumbersToRates(pts) : Object.fromEntries(pts.map((p) => [p.ym, p.value]));
    onChange({ values: { ...s.values, ...vals } });
  };

  const byYear = useMemo(() => {
    const map = new Map<string, Record<string, number>>();
    for (const ym of months) {
      const y = ym.slice(0, 4);
      if (!map.has(y)) map.set(y, {});
      map.get(y)![ym.slice(5, 7)] = s.values[ym];
    }
    return Array.from(map.entries());
  }, [months, s.values]);

  return (
    <div style={{ border: '1px solid var(--dm-line)', borderRadius: 8, marginBottom: 10, background: 'var(--dm-paper-tint)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', cursor: 'pointer' }} onClick={onToggle}>
        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        <strong style={{ color: 'var(--dm-ink)', flex: 1 }}>{s.name}</strong>
        <span className="field-hint">
          {months.length > 0 ? `${months.length} meses · ${formatYMBR(months[0])} a ${formatYMBR(months[months.length - 1])}` : 'sem valores'}
        </span>
        <button
          type="button"
          className="btn btn-sm btn-danger"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          <Trash2 size={13} />
        </button>
      </div>
      {open && (
        <div style={{ padding: '0 12px 12px' }}>
          <div className="grid-2" style={{ marginBottom: 10 }}>
            <div className="field">
              <label>Nome da série</label>
              <input value={s.name} onChange={(e) => onChange({ name: e.target.value })} />
            </div>
            <div className="field">
              <label>Fonte / fundamento (sai no demonstrativo)</label>
              <input
                value={s.description}
                onChange={(e) => onChange({ description: e.target.value })}
                placeholder="Ex.: Tabela prática do TJ, cláusula 5.2 do contrato"
              />
            </div>
          </div>

          <div className="subtabs">
            {(['TABLE', 'PASTE', 'FILL', 'FILE'] as const).map((m) => (
              <button key={m} type="button" className={`subtab ${mode === m ? 'active' : ''}`} onClick={() => setMode(m)}>
                {m === 'TABLE' ? 'Editar mês a mês' : m === 'PASTE' ? 'Colar valores' : m === 'FILL' ? 'Taxa constante em intervalo' : 'Importar arquivo'}
              </button>
            ))}
          </div>

          {mode === 'TABLE' && (
            <div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', marginBottom: 10, flexWrap: 'wrap' }}>
                <div className="field">
                  <label>Incluir competência</label>
                  <input type="month" value={newMonth} onChange={(e) => setNewMonth(e.target.value)} />
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={!newMonth}
                  onClick={() => {
                    onChange({ values: { ...s.values, [newMonth]: s.values[newMonth] ?? 0 } });
                    setNewMonth('');
                  }}
                >
                  <Plus size={13} /> Incluir
                </button>
                {months.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => window.confirm('Apagar todos os valores desta série?') && onChange({ values: {} })}
                  >
                    Limpar valores
                  </button>
                )}
              </div>
              {byYear.length === 0 ? (
                <p className="field-hint">Nenhum valor. Cole, importe ou gere uma taxa constante.</p>
              ) : (
                <div className="table-wrap" style={{ maxHeight: 360, overflowY: 'auto' }}>
                  <table className="dm-table series-grid">
                    <thead>
                      <tr>
                        <th>Ano</th>
                        {['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map((m) => (
                          <th key={m} className="num">{m}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {byYear.map(([y, vals]) => (
                        <tr key={y}>
                          <td><strong>{y}</strong></td>
                          {['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map((m) => {
                            const ym = `${y}-${m}`;
                            const has = ym in s.values;
                            return (
                              <td key={m} className="num">
                                <input
                                  key={`${ym}:${has ? vals[m] : ''}`}
                                  className="cell-input"
                                  defaultValue={has ? String(vals[m]).replace('.', ',') : ''}
                                  placeholder="–"
                                  onBlur={(e) => {
                                    const raw = e.target.value.trim();
                                    const next = { ...s.values };
                                    if (!raw) {
                                      if (!has) return;
                                      delete next[ym];
                                    } else {
                                      const v = parsePercent(raw);
                                      if (v === null || v === s.values[ym]) return;
                                      next[ym] = v;
                                    }
                                    onChange({ values: next });
                                  }}
                                />
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {mode === 'PASTE' && (
            <div>
              <div className="field">
                <label>Uma competência por linha: MM/AAAA [TAB ou ;] valor</label>
                <textarea
                  rows={6}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder={'01/2024\t0,42\n02/2024\t0,83\nmar/2024;0,16'}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, gap: 10, flexWrap: 'wrap' }}>
                <label className="checkbox-row">
                  <input type="checkbox" checked={pasteIsIndex} onChange={(e) => setPasteIsIndex(e.target.checked)} />
                  <span>Os valores são número-índice acumulado (converter em variação mensal)</span>
                </label>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={pastePts.length === 0}
                  onClick={() => {
                    applyPoints(pastePts, pasteIsIndex);
                    setPasteText('');
                    setMode('TABLE');
                  }}
                >
                  Aplicar {pastePts.length} competência(s)
                </button>
              </div>
            </div>
          )}

          {mode === 'FILL' && (
            <div className="grid-4" style={{ alignItems: 'end' }}>
              <div className="field">
                <label>De</label>
                <input type="month" value={fillFrom} onChange={(e) => setFillFrom(e.target.value)} />
              </div>
              <div className="field">
                <label>Até</label>
                <input type="month" value={fillTo} onChange={(e) => setFillTo(e.target.value)} />
              </div>
              <div className="field">
                <label>Taxa mensal (%)</label>
                <input value={fillRate} onChange={(e) => setFillRate(e.target.value)} />
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const v = parsePercent(fillRate);
                  if (v === null || !fillFrom || !fillTo || fillFrom > fillTo) return;
                  const next = { ...s.values };
                  for (const ym of monthRange(fillFrom, fillTo)) next[ym] = v;
                  onChange({ values: next });
                  setMode('TABLE');
                }}
              >
                Preencher intervalo
              </button>
            </div>
          )}

          {mode === 'FILE' && (
            <ImportWizard
              valueKind="PERCENT"
              valueLabel="valor (%)"
              importLabel={(n) => `Importar ${n} competência(s)`}
              hint="Planilha ou PDF com uma coluna de competência (MM/AAAA ou data) e outra com a variação mensal ou o número-índice."
              extraOptions={
                <label className="checkbox-row">
                  <input type="checkbox" checked={fileIsIndex} onChange={(e) => setFileIsIndex(e.target.checked)} />
                  <span>Os valores são número-índice acumulado (converter em variação mensal)</span>
                </label>
              }
              onImport={(rows) => {
                applyPoints(rows.map((r) => ({ ym: r.date.slice(0, 7), value: r.value })), fileIsIndex);
                setMode('TABLE');
              }}
            />
          )}
        </div>
      )}
    </div>
  );
};
