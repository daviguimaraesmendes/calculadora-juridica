import React, { useEffect, useState } from 'react';
import { Cloud, Download, RefreshCw, Upload, X } from 'lucide-react';
import type { CalculationState, IndicesDatabase } from '../types/calculator';
import {
  getSavedGitHubToken,
  listSavedGists,
  loadCalculationFromGist,
  saveCalculationToGist,
  setSavedGitHubToken,
  type SavedGistItem,
} from '../utils/gistSync';
import { downloadFile, formatYMBR } from '../utils/format';
import { normalizeState, stripIdentity } from '../engine/state';

interface Props {
  mode: 'CLOUD' | 'INDICES';
  state: CalculationState;
  db: IndicesDatabase | null;
  onImportState: (next: CalculationState) => void;
  onClose: () => void;
}

export const CloudIndicesModal: React.FC<Props> = ({
  mode,
  state,
  db,
  onImportState,
  onClose,
}) => {
  const [token, setToken] = useState(getSavedGitHubToken());
  const [gists, setGists] = useState<SavedGistItem[]>([]);
  const [activeGistId, setActiveGistId] = useState<string>('');
  const [status, setStatus] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [stripResp, setStripResp] = useState(false);
  const [stripParties, setStripParties] = useState(false);
  const [stripProcess, setStripProcess] = useState(false);
  const [viewKey, setViewKey] = useState('');

  const refreshGists = async (tok: string) => {
    if (!tok.trim()) return;
    setLoading(true);
    setStatus('');
    try {
      const items = await listSavedGists(tok.trim());
      setGists(items);
    } catch (e: any) {
      setStatus(e.message || 'Erro ao listar Gists.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (mode === 'CLOUD' && token) {
      refreshGists(token);
    }
  }, [mode]);

  const handleSaveToken = () => {
    setSavedGitHubToken(token);
    setStatus('Token salvo apenas no navegador deste computador.');
    refreshGists(token);
  };

  const handleSaveGist = async (updateExisting: boolean) => {
    if (!token.trim()) {
      setStatus('Informe um Personal Access Token do GitHub com permissão "gist".');
      return;
    }
    setLoading(true);
    setStatus('');
    try {
      const saved = await saveCalculationToGist(
        token.trim(),
        { ...state, updatedAt: new Date().toISOString() },
        updateExisting ? activeGistId || undefined : undefined
      );
      setActiveGistId(saved.id);
      setStatus(`Salvo em Gist privado: "${saved.description}".`);
      await refreshGists(token.trim());
    } catch (e: any) {
      setStatus(e.message || 'Falha ao salvar Gist.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoadGist = async (gistId: string) => {
    setLoading(true);
    setStatus('');
    try {
      const loaded = normalizeState(await loadCalculationFromGist(token.trim(), gistId));
      setActiveGistId(gistId);
      onImportState(loaded);
      setStatus('Cálculo carregado da nuvem.');
    } catch (e: any) {
      setStatus(e.message || 'Falha ao abrir Gist.');
    } finally {
      setLoading(false);
    }
  };

  const handleExportJSON = () => {
    const out = stripIdentity(state, { responsible: stripResp, parties: stripParties, process: stripProcess });
    const slug = (out.caseInfo.processNumber || out.title || 'calculo')
      .toLowerCase()
      .replace(/[^0-9a-z]+/g, '-')
      .replace(/^-|-$/g, '');
    downloadFile(
      `${slug || 'calculo'}.json`,
      JSON.stringify({ ...out, updatedAt: new Date().toISOString() }, null, 2)
    );
  };

  const handleImportJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        onImportState(normalizeState(JSON.parse(String(reader.result))));
        setStatus('Arquivo JSON importado com sucesso.');
      } catch (err: any) {
        setStatus(err.message || 'Erro ao ler arquivo JSON.');
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="card-title" style={{ marginBottom: 16 }}>
          <span>
            {mode === 'CLOUD'
              ? 'Salvar / Sincronizar Cálculos (JSON e GitHub Gist Privado)'
              : 'Índices Oficiais Carregados (BCB SGS e IBGE)'}
          </span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {mode === 'CLOUD' ? (
          <div>
            <div className="card" style={{ marginBottom: 16 }}>
              <div className="card-title">Arquivo Local (.json – ideal para pasta do processo no iCloud)</div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary" onClick={handleExportJSON}>
                  <Download size={15} /> Baixar cálculo (.json)
                </button>
                <label className="btn" style={{ cursor: 'pointer' }}>
                  <Upload size={15} /> Abrir arquivo (.json)
                  <input
                    type="file"
                    accept="application/json,.json"
                    onChange={handleImportJSON}
                    style={{ display: 'none' }}
                  />
                </label>
              </div>
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 12 }}>
                <span className="field-hint">Ao baixar o .json, remover:</span>
                <label className="checkbox-row">
                  <input type="checkbox" checked={stripResp} onChange={(e) => setStripResp(e.target.checked)} />
                  <span>dados do responsável</span>
                </label>
                <label className="checkbox-row">
                  <input type="checkbox" checked={stripParties} onChange={(e) => setStripParties(e.target.checked)} />
                  <span>nomes e documentos das partes</span>
                </label>
                <label className="checkbox-row">
                  <input type="checkbox" checked={stripProcess} onChange={(e) => setStripProcess(e.target.checked)} />
                  <span>processo, juízo, título e notas</span>
                </label>
              </div>
            </div>

            <div className="card">
              <div className="card-title">Sincronização na Nuvem – GitHub Gist Privado</div>
              <p className="field-hint" style={{ marginTop: 0, marginBottom: 12 }}>
                Permite salvar e abrir cálculos de qualquer computador usando Gists privados da sua
                própria conta GitHub. O token fica armazenado apenas no navegador local. Crie um
                token clássico em GitHub → Settings → Developer settings → Personal access tokens
                marcando apenas o escopo <code>gist</code>.
              </p>

              <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                <input
                  type="password"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="ghp_... (Token GitHub com escopo gist)"
                  style={{
                    flex: 1,
                    padding: '8px 10px',
                    borderRadius: 7,
                    border: '1px solid var(--dm-line)',
                    background: 'var(--dm-paper)',
                  }}
                />
                <button type="button" className="btn" onClick={handleSaveToken}>
                  Conectar
                </button>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={loading || !token}
                  onClick={() => handleSaveGist(false)}
                >
                  <Cloud size={15} /> Salvar como Novo Gist Privado
                </button>
                {activeGistId && (
                  <button
                    type="button"
                    className="btn"
                    disabled={loading}
                    onClick={() => handleSaveGist(true)}
                  >
                    Atualizar Gist Aberto
                  </button>
                )}
                <button
                  type="button"
                  className="btn"
                  disabled={loading || !token}
                  onClick={() => refreshGists(token)}
                >
                  <RefreshCw size={14} /> Recarregar Lista
                </button>
              </div>

              {status && <div className="notice-box">{status}</div>}

              {gists.length > 0 && (
                <div className="table-wrap">
                  <table className="dm-table">
                    <thead>
                      <tr>
                        <th>Cálculo salvo</th>
                        <th>Última atualização</th>
                        <th style={{ width: 90 }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {gists.map((g) => (
                        <tr key={g.id}>
                          <td>{g.description}</td>
                          <td>{new Date(g.updatedAt).toLocaleString('pt-BR')}</td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => handleLoadGist(g.id)}
                            >
                              Abrir
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div>
            <p className="field-hint" style={{ marginTop: 0, marginBottom: 14 }}>
              As séries abaixo são atualizadas automaticamente todos os dias via GitHub Actions
              diretamente das APIs oficiais do Banco Central (SGS) e do IBGE (Agregados). Última
              sincronização:{' '}
              <strong>
                {db?.updatedAt ? new Date(db.updatedAt).toLocaleString('pt-BR') : 'Carregando...'}
              </strong>
              .
            </p>
            {db && (
              <div className="table-wrap">
                <table className="dm-table">
                  <thead>
                    <tr>
                      <th>Índice</th>
                      <th>Fonte Oficial</th>
                      <th>Início</th>
                      <th>Última Competência</th>
                      <th className="num">Meses</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(db.meta)
                      .sort((a, b) => (a[1].group || '').localeCompare(b[1].group || ''))
                      .map(([key, m]) => (
                      <tr key={key}>
                        <td>
                          <strong>{m.name}</strong>
                          <div className="field-hint">{m.description}</div>
                        </td>
                        <td>{m.source}</td>
                        <td>{m.firstMonth ? formatYMBR(m.firstMonth) : '–'}</td>
                        <td>
                          <span className="pill pill-accent">
                            {m.lastMonth ? formatYMBR(m.lastMonth) : '–'}
                          </span>
                        </td>
                        <td className="num">{m.count}</td>
                        <td>
                          <button type="button" className="btn btn-sm" onClick={() => setViewKey(viewKey === key ? '' : key)}>
                            {viewKey === key ? 'Fechar' : 'Ver série'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {db && viewKey && db.series[viewKey] && <SeriesTable name={db.meta[viewKey]?.name || viewKey} values={db.series[viewKey]} />}
          </div>
        )}
      </div>
    </div>
  );
};

const MONTHS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];

const SeriesTable: React.FC<{ name: string; values: Record<string, number> }> = ({ name, values }) => {
  const years = Array.from(new Set(Object.keys(values).map((k) => k.slice(0, 4)))).sort().reverse();
  const accum = (y: string) => {
    let f = 1;
    let any = false;
    for (const m of MONTHS) {
      const v = values[`${y}-${m}`];
      if (typeof v === 'number') {
        f *= 1 + v / 100;
        any = true;
      }
    }
    return any ? ((f - 1) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : '';
  };
  return (
    <div style={{ marginTop: 16 }}>
      <div className="card-title">{name} – variação mensal (%)</div>
      <div className="table-wrap" style={{ maxHeight: 380, overflowY: 'auto' }}>
        <table className="dm-table series-grid" style={{ fontSize: 11.5 }}>
          <thead>
            <tr>
              <th>Ano</th>
              {MONTHS.map((m) => (
                <th key={m} className="num">{m}</th>
              ))}
              <th className="num">No ano</th>
            </tr>
          </thead>
          <tbody>
            {years.map((y) => (
              <tr key={y}>
                <td><strong>{y}</strong></td>
                {MONTHS.map((m) => {
                  const v = values[`${y}-${m}`];
                  return (
                    <td key={m} className="num">
                      {typeof v === 'number' ? v.toLocaleString('pt-BR', { maximumFractionDigits: 4 }) : ''}
                    </td>
                  );
                })}
                <td className="num"><strong>{accum(y)}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
