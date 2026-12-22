import React, { useEffect, useState } from 'react';
import { Cloud, Copy, Download, FolderOpen, KeyRound, RefreshCw, Trash2, Upload, X } from 'lucide-react';
import { calcLink, loadRecents, type RecentCalc } from '../utils/cloudCalc';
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
  cloudStatus?: 'NEVER' | 'SAVED' | 'DIRTY';
  onSaveCloud?: () => Promise<string>;
  onOpenCloud?: (idOrLink: string) => Promise<void>;
  onDuplicate?: () => void;
  onDeleteCloud?: () => Promise<boolean>;
}

export const CloudIndicesModal: React.FC<Props> = ({
  mode,
  state,
  db,
  onImportState,
  onClose,
  cloudStatus = 'NEVER',
  onSaveCloud,
  onOpenCloud,
  onDuplicate,
  onDeleteCloud,
}) => {
  const [openText, setOpenText] = useState('');
  const [idStatus, setIdStatus] = useState('');
  const [idBusy, setIdBusy] = useState(false);
  const [recents, setRecents] = useState<RecentCalc[]>(() => loadRecents());
  const [showToken, setShowToken] = useState(false);

  const idAction = async (fn: () => Promise<string | void>) => {
    setIdBusy(true);
    setIdStatus('');
    try {
      const msg = await fn();
      if (msg) setIdStatus(msg);
    } catch (e: any) {
      setIdStatus(e.message || 'Falha na operação.');
    } finally {
      setIdBusy(false);
      setRecents(loadRecents());
    }
  };

  const copyLink = async () => {
    const link = calcLink(state.calcId);
    try {
      await navigator.clipboard.writeText(link);
      setIdStatus('Link copiado.');
    } catch {
      setIdStatus(link);
    }
  };
  const [token, setToken] = useState(getSavedGitHubToken());
  const [gists, setGists] = useState<SavedGistItem[]>([]);
  const [activeGistId, setActiveGistId] = useState<string>('');
  const [status, setStatus] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [stripResp, setStripResp] = useState(false);
  const [stripParties, setStripParties] = useState(false);
  const [stripProcess, setStripProcess] = useState(false);
  const [viewKey, setViewKey] = useState('');

  const refreshGists = async (tok: string, silent = false) => {
    if (!tok.trim()) return;
    setLoading(true);
    setStatus('');
    try {
      const items = await listSavedGists(tok.trim());
      setGists(items);
    } catch (e: any) {
      if (!silent) setStatus(e.message || 'Erro ao listar Gists.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (mode === 'CLOUD' && token) {
      refreshGists(token, true);
    }
  }, [mode]);

  const handleSaveToken = () => {
    setSavedGitHubToken(token);
    setIdStatus(token.trim() ? 'Token salvo apenas no navegador deste computador.' : 'Token removido deste navegador.');
    refreshGists(token, true);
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
        const next = normalizeState(JSON.parse(String(reader.result)));
        if (
          state.parcels.length > 0 &&
          cloudStatus !== 'SAVED' &&
          !window.confirm('Importar o arquivo? O cálculo atual tem alterações não salvas e será substituído neste navegador.')
        )
          return;
        onImportState(next);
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
              ? 'Identificador, nuvem e arquivos do cálculo'
              : 'Índices Oficiais Carregados (BCB SGS e IBGE)'}
          </span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {mode === 'CLOUD' ? (
          <div>
            <div className="card" style={{ marginBottom: 16 }}>
              <div className="card-title">Identificador do cálculo</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 8 }}>
                <span className="calc-id-code" style={{ fontSize: 20 }}>{state.calcId}</span>
                <span className="field-hint">
                  {cloudStatus === 'SAVED'
                    ? `Salvo na nuvem em ${new Date(state.cloudSavedAt!).toLocaleString('pt-BR')}.`
                    : cloudStatus === 'DIRTY'
                      ? `Alterações posteriores ao salvamento de ${new Date(state.cloudSavedAt!).toLocaleString('pt-BR')} ainda não salvas.`
                      : 'Ainda não salvo na nuvem.'}
                </span>
              </div>
              {cloudStatus !== 'NEVER' && (
                <div className="cloud-direct-link">
                  <strong>Link de acesso:</strong>{' '}
                  <a
                    href={calcLink(state.calcId)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="report-calc-link"
                  >
                    {calcLink(state.calcId)}
                  </a>
                </div>
              )}
              {state.basedOn && (
                <div className="field-hint" style={{ marginTop: 0, marginBottom: 8 }}>
                  Elaborado a partir do cálculo{' '}
                  <a
                    href={calcLink(state.basedOn.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="calc-id-code report-calc-origin-link"
                  >
                    {state.basedOn.id}
                  </a>
                  {state.basedOn.savedAt ? ` (salvo em ${new Date(state.basedOn.savedAt).toLocaleString('pt-BR')})` : ''}.
                </div>
              )}
              <p className="field-hint" style={{ marginTop: 0, marginBottom: 12 }}>
                Cada cálculo novo recebe um identificador. Salvo na nuvem, ele reabre o cálculo em qualquer
                computador, por qualquer pessoa que o tenha (inclusive o juízo, pelo link impresso no
                demonstrativo), sem login. A cópia fica cifrada no GitHub e só pode ser lida com o identificador.
                Quem abre pelo identificador recebe uma cópia com identificador próprio: o cálculo salvo nunca é
                alterado, e alterações posteriores ao salvamento geram nova versão, com novo identificador.
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={idBusy || !token || !onSaveCloud || cloudStatus === 'SAVED'}
                  onClick={() => idAction(async () => {
                    const prev = state.calcId;
                    const id = await onSaveCloud!();
                    return id !== prev
                      ? `Nova versão salva com o identificador ${id}. A versão anterior (${prev}) permanece inalterada.`
                      : 'Cálculo salvo na nuvem.';
                  })}
                >
                  <Cloud size={15} />{' '}
                  {cloudStatus === 'NEVER'
                    ? 'Salvar na nuvem'
                    : cloudStatus === 'DIRTY'
                      ? 'Salvar nova versão (novo identificador)'
                      : 'Salvo na nuvem'}
                </button>
                <button type="button" className="btn" disabled={cloudStatus === 'NEVER'} onClick={copyLink}>
                  <Copy size={14} /> Copiar link
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    if (window.confirm('Criar uma cópia deste cálculo com novo identificador? O original permanece salvo como está.')) {
                      onDuplicate?.();
                      setIdStatus('Cópia criada com novo identificador (ainda não salva na nuvem).');
                    }
                  }}
                >
                  Duplicar com novo identificador
                </button>
                {cloudStatus !== 'NEVER' && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={idBusy || !token}
                    onClick={() => {
                      if (!window.confirm(`Remover da nuvem o cálculo ${state.calcId}? O link e o identificador deixarão de abri-lo. A cópia neste navegador continua.`)) return;
                      idAction(async () => ((await onDeleteCloud?.()) ? 'Removido da nuvem.' : 'Não havia cópia na nuvem.'));
                    }}
                  >
                    <Trash2 size={14} /> Remover da nuvem
                  </button>
                )}
              </div>
              {!token && (
                <div className="field-hint" style={{ marginBottom: 12 }}>
                  Para salvar, configure abaixo o token do GitHub com permissão de escrita (só o titular do
                  repositório grava; qualquer pessoa abre pelo identificador).
                </div>
              )}

              <div className="field" style={{ marginBottom: 8 }}>
                <label>Abrir cálculo por identificador ou link</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    value={openText}
                    onChange={(e) => setOpenText(e.target.value)}
                    placeholder="XXXX-XXXX-XXXX-XXXX ou link"
                    style={{ flex: 1 }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && openText.trim()) idAction(async () => onOpenCloud?.(openText.trim()));
                    }}
                  />
                  <button
                    type="button"
                    className="btn"
                    disabled={idBusy || !openText.trim()}
                    onClick={() => idAction(async () => onOpenCloud?.(openText.trim()))}
                  >
                    <FolderOpen size={14} /> Abrir
                  </button>
                </div>
              </div>

              {idStatus && <div className="notice-box">{idStatus}</div>}

              {recents.length > 0 && (
                <div className="table-wrap" style={{ marginTop: 8 }}>
                  <table className="dm-table" style={{ fontSize: 12 }}>
                    <thead>
                      <tr>
                        <th>Identificador</th>
                        <th>Cálculo</th>
                        <th>Processo</th>
                        <th>Último uso neste navegador</th>
                        <th style={{ width: 70 }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {recents.map((r) => (
                        <tr key={r.id}>
                          <td className="calc-id-code">{r.id}</td>
                          <td>{r.title || '–'}</td>
                          <td>{r.process || '–'}</td>
                          <td>{new Date(r.at).toLocaleString('pt-BR')}</td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={idBusy || r.id === state.calcId}
                              onClick={() => idAction(async () => onOpenCloud?.(r.id))}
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

              <div style={{ marginTop: 12 }}>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowToken(!showToken)}>
                  <KeyRound size={13} /> {token ? 'Token do GitHub configurado – alterar' : 'Configurar token do GitHub'}
                </button>
                {showToken && (
                  <div style={{ marginTop: 10 }}>
                    <p className="field-hint" style={{ marginTop: 0 }}>
                      GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens:
                      acesso só ao repositório <code>calculadora-juridica</code>, permissão{' '}
                      <code>Contents: Read and write</code> (e, se quiser usar também os Gists abaixo,{' '}
                      <code>Gists: Read and write</code> em Account permissions). O token fica apenas neste navegador.
                    </p>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        type="password"
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                        placeholder="github_pat_..."
                        style={{ flex: 1 }}
                      />
                      <button type="button" className="btn" onClick={handleSaveToken}>
                        Salvar token
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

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
              <div className="card-title">Alternativa – Gist privado da sua conta GitHub</div>
              <p className="field-hint" style={{ marginTop: 0, marginBottom: 12 }}>
                Cópia em texto aberto num Gist privado da sua conta (usa o mesmo token, com permissão de Gists).
              </p>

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
