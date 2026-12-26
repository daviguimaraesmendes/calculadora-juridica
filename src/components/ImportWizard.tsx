import React, { useMemo, useState } from 'react';
import { FileUp, Loader2 } from 'lucide-react';
import {
  autoDetectMapping,
  columnCount,
  columnLabel,
  extractFromLines,
  extractRows,
  readImportFile,
  type ColumnMapping,
  type ImportedRow,
  type ImportSource,
} from '../engine/importers';
import { formatBRL, formatDateBR, formatPercent } from '../utils/format';

interface Props {
  valueKind: 'MONEY' | 'PERCENT';
  valueLabel: string;
  importLabel: (n: number) => string;
  onImport: (rows: ImportedRow[]) => void;
  /** Opções adicionais (categoria, regime...) exibidas antes do botão de importar */
  extraOptions?: React.ReactNode;
  hint?: React.ReactNode;
}

export const ImportWizard: React.FC<Props> = ({
  valueKind,
  valueLabel,
  importLabel,
  onImport,
  extraOptions,
  hint,
}) => {
  const [source, setSource] = useState<ImportSource | null>(null);
  const [tableIdx, setTableIdx] = useState(0);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [pdfMode, setPdfMode] = useState<'COLUMNS' | 'LINES'>('LINES');
  const [valueOrdinal, setValueOrdinal] = useState(1);
  const [skipTotals, setSkipTotals] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [excluded, setExcluded] = useState<Set<number>>(new Set());

  const table = source?.tables[tableIdx];
  const ncol = table ? columnCount(table.rows) : 0;

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLoading(true);
    setError('');
    setExcluded(new Set());
    try {
      const src = await readImportFile(file);
      if (src.tables.length === 0 || src.tables.every((t) => t.rows.length === 0)) {
        throw new Error(src.warning || 'Nenhum conteúdo legível encontrado no arquivo.');
      }
      // Escolhe a aba com mais linhas que tenham data
      let best = 0;
      let bestScore = -1;
      src.tables.forEach((t, i) => {
        const m = autoDetectMapping(t.rows, valueKind);
        const score = extractRows(t.rows, m, { valueKind, skipTotals: true }).rows.length;
        if (score > bestScore) {
          best = i;
          bestScore = score;
        }
      });
      setSource(src);
      setTableIdx(best);
      setMapping(autoDetectMapping(src.tables[best].rows, valueKind));
      setPdfMode(src.kind === 'PDF' ? 'LINES' : 'COLUMNS');
      if (src.warning) setError(src.warning);
    } catch (err: any) {
      setSource(null);
      setError(err?.message || 'Falha ao ler o arquivo.');
    } finally {
      setLoading(false);
    }
  };

  const outcome = useMemo(() => {
    if (!source || !table) return null;
    if (source.kind === 'PDF' && pdfMode === 'LINES' && source.lines) {
      return extractFromLines(source.lines, { valueOrdinal, skipTotals, valueKind });
    }
    if (!mapping) return null;
    return extractRows(table.rows, mapping, { valueKind, skipTotals });
  }, [source, table, mapping, pdfMode, valueOrdinal, skipTotals, valueKind]);

  const selected = outcome ? outcome.rows.filter((r) => !excluded.has(r.sourceIndex)) : [];

  const toggleRow = (idx: number) => {
    const next = new Set(excluded);
    if (next.has(idx)) next.delete(idx);
    else next.add(idx);
    setExcluded(next);
  };

  const colSelect = (key: keyof ColumnMapping, label: string, optional = false) => (
    <div className="field">
      <label>{label}</label>
      <select
        value={mapping ? mapping[key] : -1}
        onChange={(e) => mapping && setMapping({ ...mapping, [key]: Number(e.target.value) })}
      >
        {optional && <option value={-1}>(nenhuma)</option>}
        {Array.from({ length: ncol }, (_, c) => (
          <option key={c} value={c}>
            {columnLabel(table!.rows, mapping?.headerRow ?? -1, c)}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        <label className="btn btn-primary" style={{ cursor: 'pointer' }}>
          {loading ? <Loader2 size={15} className="spin" /> : <FileUp size={15} />}
          Escolher arquivo (Excel, ODS, CSV, PDF{valueKind === 'MONEY' && ' ou .PJC'})
          <input
            type="file"
            accept={`.xlsx,.xlsm,.xls,.ods,.csv,.tsv,.txt,.pdf,application/pdf${valueKind === 'MONEY' ? ',.pjc,.PJC' : ''}`}
            onChange={handleFile}
            style={{ display: 'none' }}
          />
        </label>
        {source && (
          <span className="field-hint">
            {source.fileName} · {source.kind === 'PDF' ? `${source.lines?.length || 0} linhas de texto` : `${source.tables.length} aba(s)`}
          </span>
        )}
      </div>
      {hint && !source && <div className="field-hint" style={{ marginBottom: 8 }}>{hint}</div>}
      {error && <div className="notice-box">{error}</div>}

      {source && table && (
        <>
          <div className="grid-4" style={{ marginBottom: 12 }}>
            {source.kind === 'SPREADSHEET' && source.tables.length > 1 && (
              <div className="field">
                <label>Aba da planilha</label>
                <select
                  value={tableIdx}
                  onChange={(e) => {
                    const i = Number(e.target.value);
                    setTableIdx(i);
                    setMapping(autoDetectMapping(source.tables[i].rows, valueKind));
                    setExcluded(new Set());
                  }}
                >
                  {source.tables.map((t, i) => (
                    <option key={t.name} value={i}>
                      {t.name} ({t.rows.length} linhas)
                    </option>
                  ))}
                </select>
              </div>
            )}
            {source.kind === 'PDF' && (
              <div className="field">
                <label>Leitura do PDF</label>
                <select value={pdfMode} onChange={(e) => setPdfMode(e.target.value as 'COLUMNS' | 'LINES')}>
                  <option value="LINES">Linha a linha (data + valor da linha)</option>
                  <option value="COLUMNS">Por colunas detectadas</option>
                </select>
              </div>
            )}
            {source.kind === 'PDF' && pdfMode === 'LINES' ? (
              <div className="field">
                <label>Qual valor da linha usar</label>
                <select value={valueOrdinal} onChange={(e) => setValueOrdinal(Number(e.target.value))}>
                  <option value={1}>1º valor da linha</option>
                  <option value={2}>2º valor</option>
                  <option value={3}>3º valor</option>
                  <option value={4}>4º valor</option>
                  <option value={-1}>Último valor da linha</option>
                </select>
                <span className="field-hint">Em demonstrativos, o 1º valor costuma ser o histórico/original.</span>
              </div>
            ) : (
              <>
                <div className="field">
                  <label>Linha de cabeçalho</label>
                  <select
                    value={mapping?.headerRow ?? -1}
                    onChange={(e) => mapping && setMapping({ ...mapping, headerRow: Number(e.target.value) })}
                  >
                    <option value={-1}>Sem cabeçalho</option>
                    {table.rows.slice(0, 40).map((r, i) => (
                      <option key={i} value={i}>
                        Linha {i + 1}: {r.map((c) => (c === null ? '' : String(c))).join(' | ').slice(0, 60)}
                      </option>
                    ))}
                  </select>
                </div>
                {colSelect('dateCol', 'Coluna da data / competência')}
                {colSelect('valueCol', `Coluna do ${valueLabel}`)}
                {colSelect('descCol', 'Coluna da descrição', true)}
              </>
            )}
          </div>

          <label className="checkbox-row" style={{ marginBottom: 10 }}>
            <input type="checkbox" checked={skipTotals} onChange={(e) => setSkipTotals(e.target.checked)} />
            <span>Ignorar linhas de total / subtotal</span>
          </label>

          {extraOptions && <div style={{ marginBottom: 12 }}>{extraOptions}</div>}

          {outcome && (
            <>
              <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
                <table className="dm-table" style={{ fontSize: 12 }}>
                  <thead>
                    <tr>
                      <th style={{ width: 30 }}></th>
                      <th>Data</th>
                      <th className="num">{valueLabel}</th>
                      <th>Descrição</th>
                    </tr>
                  </thead>
                  <tbody>
                    {outcome.rows.map((r) => (
                      <tr key={r.sourceIndex} style={{ opacity: excluded.has(r.sourceIndex) ? 0.45 : 1 }}>
                        <td>
                          <input
                            type="checkbox"
                            checked={!excluded.has(r.sourceIndex)}
                            onChange={() => toggleRow(r.sourceIndex)}
                          />
                        </td>
                        <td>{formatDateBR(r.date)}</td>
                        <td className="num">
                          {valueKind === 'MONEY' ? formatBRL(r.value) : formatPercent(r.value, 4)}
                        </td>
                        <td>{r.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {outcome.skipped.length > 0 && (
                <details style={{ marginTop: 8 }}>
                  <summary className="field-hint" style={{ cursor: 'pointer' }}>
                    {outcome.skipped.length} linha(s) ignorada(s) – ver motivos
                  </summary>
                  <div className="field-hint" style={{ maxHeight: 160, overflowY: 'auto' }}>
                    {outcome.skipped.slice(0, 200).map((s) => (
                      <div key={s.index}>
                        Linha {s.index + 1} ({s.reason}): {s.text.slice(0, 110)}
                      </div>
                    ))}
                  </div>
                </details>
              )}
              <div style={{ marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span className="field-hint">
                  Confira a prévia: desmarque linhas indevidas antes de importar.
                </span>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={selected.length === 0}
                  onClick={() => {
                    onImport(selected);
                    setSource(null);
                    setMapping(null);
                    setError('');
                  }}
                >
                  <FileUp size={15} /> {importLabel(selected.length)}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
};
