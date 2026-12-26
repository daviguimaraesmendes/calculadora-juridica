import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardCopy,
  Download,
  ExternalLink,
  FileUp,
  KeyRound,
  Loader2,
  MessageSquareText,
  Sparkles,
  X,
} from 'lucide-react';
import type { CalculationState } from '../types/calculator';
import { readPdfPages } from '../engine/importers';
import { FazendaRegimeFields } from './FazendaRegimePanel';
import {
  AI_FAZENDA_ID,
  AI_PROCESS_LABELS,
  FEE_BASE_LABELS,
  analyzePages,
  applyExtraction,
  autoSelectPages,
  buildDocumentMarkdown,
  buildPrompt,
  defaultSelection,
  emptyFazenda,
  estimateTokens,
  parseAiResponse,
  resolveRegime,
  reviewWarnings,
  type AiExtraction,
  type AiProcessKey,
  type AiSelection,
  type AiSource,
  type PageInfo,
} from '../engine/aiExtraction';
import { PRESET_REGIMES } from '../engine/presets';
import { createInitialState } from '../engine/state';
import {
  AI_PROVIDERS,
  OPENAI_COMPATIBLE_PRESETS,
  callAi,
  getAiKey,
  listModels,
  loadAiConfig,
  saveAiConfig,
  setAiKey,
  type AiConfig,
  type AiModelOption,
  type AiProviderId,
} from '../utils/aiProviders';
import { formatBRL, formatDateBR, todayISO } from '../utils/format';

interface Props {
  currentState: CalculationState;
  /** O cálculo atual está salvo na nuvem sem alterações pendentes */
  currentSaved: boolean;
  onApply: (next: CalculationState, summary: string) => void;
  onClose: () => void;
}

type Step = 'DOC' | 'SEND' | 'REVIEW';
type SendMode = 'KEY' | 'PROMPT';

const CATEGORY_LABELS: Record<string, string> = {
  PRINCIPAL: 'Principal',
  DANO_MORAL: 'Dano moral',
  DANO_MATERIAL: 'Dano material',
  ALUGUEL_PENSAO: 'Aluguel / pensão',
  CUSTAS_RESSARCIMENTO: 'Custas / ressarcimento',
  ABATIMENTO: 'Abatimento / pagamento',
};

const INTEREST_LABELS: Record<string, string> = {
  PARCEL_DATE: 'desde a data da parcela',
  CITACAO: 'desde a citação',
  AJUIZAMENTO: 'desde o ajuizamento',
  TRANSITO: 'desde o trânsito',
  CUSTOM: 'desde data específica',
};

export const AiWizard: React.FC<Props> = ({ currentState, currentSaved, onApply, onClose }) => {
  const [step, setStep] = useState<Step>('DOC');

  // ---- 1. Documento ----------------------------------------------------------------------
  const [pages, setPages] = useState<PageInfo[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [mask, setMask] = useState(false);
  const [reading, setReading] = useState('');
  const [docError, setDocError] = useState('');

  const handleFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    setDocError('');
    try {
      const raw = [];
      for (const f of files) {
        if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') throw new Error(`"${f.name}" não é PDF.`);
        raw.push(...(await readPdfPages(f, (d, t) => setReading(`Lendo ${f.name}: página ${d} de ${t}…`))));
      }
      const analyzed = analyzePages(raw);
      setPages(analyzed);
      setSelected(autoSelectPages(analyzed));
      if (analyzed.every((p) => p.empty)) {
        setDocError(
          'Nenhuma página tem texto (PDF digitalizado). Use "Vou anexar o PDF no chat" na etapa seguinte: Gemini, ChatGPT e Claude leem o PDF escaneado direto.'
        );
      }
    } catch (err: any) {
      setDocError(err?.message || 'Falha ao ler o PDF.');
    } finally {
      setReading('');
    }
  };

  const markdown = useMemo(() => buildDocumentMarkdown(pages, selected, mask), [pages, selected, mask]);
  const tokens = estimateTokens(markdown);
  const emptyPages = pages.filter((p) => p.empty).length;
  const files = Array.from(new Set(pages.map((p) => p.fileName)));

  const togglePage = (ref: number) => {
    const next = new Set(selected);
    if (next.has(ref)) next.delete(ref);
    else next.add(ref);
    setSelected(next);
  };

  // ---- 2. Envio --------------------------------------------------------------------------
  const [mode, setMode] = useState<SendMode>('KEY');
  const [pdfAttached, setPdfAttached] = useState(false);
  const [cfg, setCfg] = useState<AiConfig>(() => loadAiConfig());
  const [apiKey, setApiKey] = useState(() => getAiKey(loadAiConfig().provider));
  const [models, setModels] = useState<AiModelOption[]>([]);
  const [modelsMsg, setModelsMsg] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [pasted, setPasted] = useState('');
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const provider = AI_PROVIDERS[cfg.provider];
  const model = cfg.models[cfg.provider] || '';
  const prompt = useMemo(() => buildPrompt(markdown, { pdfAttached }), [markdown, pdfAttached]);

  useEffect(() => saveAiConfig(cfg), [cfg]);

  const changeProvider = (id: AiProviderId) => {
    setCfg((c) => ({ ...c, provider: id }));
    setApiKey(getAiKey(id));
    setModels([]);
    setModelsMsg('');
  };

  const changeKey = (v: string) => {
    setApiKey(v);
    setAiKey(cfg.provider, v, cfg.rememberKey);
  };

  const loadModels = async () => {
    setModelsMsg('Carregando…');
    try {
      const list = await listModels(cfg.provider, apiKey.trim(), cfg.baseUrl);
      setModels(list);
      setModelsMsg(list.length ? `${list.length} modelo(s) disponível(is).` : 'Nenhum modelo encontrado.');
    } catch (err: any) {
      setModelsMsg(err?.message || 'Falha ao carregar os modelos.');
    }
  };

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
    } catch {
      const ta = document.getElementById('ai-prompt-text') as HTMLTextAreaElement | null;
      ta?.select();
      document.execCommand('copy');
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const downloadPrompt = () => {
    const blob = new Blob([prompt], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'prompt-calculo.md';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  // ---- 3. Revisão ------------------------------------------------------------------------
  const [extraction, setExtraction] = useState<AiExtraction | null>(null);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [sel, setSel] = useState<AiSelection>({});
  const [target, setTarget] = useState<'NEW' | 'MERGE'>('NEW');
  const [rawResponse, setRawResponse] = useState('');

  const readResponse = (text: string) => {
    const { data, warnings } = parseAiResponse(text);
    setRawResponse(text);
    setExtraction(data);
    setParseWarnings(warnings);
    setSel(defaultSelection(data));
    setStep('REVIEW');
  };

  const sendToAi = async () => {
    setSendError('');
    if (!markdown.trim()) {
      setSendError('Nenhuma página com texto selecionada.');
      return;
    }
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setSending(true);
    try {
      const text = await callAi({
        provider: cfg.provider,
        model,
        apiKey: apiKey.trim(),
        baseUrl: cfg.baseUrl,
        prompt: buildPrompt(markdown),
        signal: ctrl.signal,
      });
      readResponse(text);
    } catch (err: any) {
      setSendError(err?.name === 'AbortError' ? 'Envio cancelado.' : err?.message || 'Falha na chamada à IA.');
    } finally {
      setSending(false);
      abortRef.current = null;
    }
  };

  const readPasted = () => {
    setSendError('');
    try {
      readResponse(pasted);
    } catch (err: any) {
      setSendError(err?.message || 'Não foi possível ler a resposta.');
    }
  };

  // Cálculo novo começa com a data-base de hoje
  const baseDate = target === 'NEW' ? todayISO() : currentState.caseInfo.baseDate;
  const localWarnings = useMemo(() => (extraction ? reviewWarnings(extraction, baseDate) : []), [extraction, baseDate]);
  const regime = useMemo(() => (extraction ? resolveRegime(extraction) : null), [extraction]);
  // Regime da Fazenda Pública marcado sem o devedor: a data de início da EC 136/2025 depende dele
  const regimePending = !!sel.regime && !!extraction?.regime && !regime;
  const selectedCount = Object.values(sel).filter(Boolean).length;

  const apply = () => {
    if (!extraction) return;
    if (target === 'NEW' && currentState.parcels.length > 0 && !currentSaved) {
      const ok = window.confirm(
        `Criar um novo cálculo com os dados da IA? O cálculo atual (${currentState.calcId}) não está salvo na nuvem e será substituído neste navegador.`
      );
      if (!ok) return;
    }
    const base = target === 'NEW' ? createInitialState() : currentState;
    const next = applyExtraction(base, extraction, sel, target);
    const nParcels = extraction.parcelas.filter((_, i) => sel[`parcela.${i}`]).length;
    onApply(
      next,
      `Dados preenchidos com IA: ${nParcels} parcela(s) e ${selectedCount} item(ns) aplicados. Confira cada aba antes de usar o demonstrativo.`
    );
  };

  const changeRegime = (presetId: string) =>
    setExtraction((ex) =>
      ex?.regime
        ? {
            ...ex,
            regime: { ...ex.regime, presetId, justificativa: null },
            fazendaPublica: presetId === AI_FAZENDA_ID ? ex.fazendaPublica ?? emptyFazenda() : ex.fazendaPublica,
          }
        : ex
    );

  const setAll = (prefix: string, count: number, value: boolean) => {
    const next = { ...sel };
    for (let i = 0; i < count; i++) next[`${prefix}.${i}`] = value;
    setSel(next);
  };

  const sourceRef = (s: AiSource | undefined | null) => {
    if (!s || (!s.pagina && !s.trecho)) return <span className="ai-source ai-source-missing">sem fonte indicada</span>;
    const pg = s.pagina ? pages[s.pagina - 1] : undefined;
    const where = s.pagina
      ? pg && files.length > 1
        ? `p. ${s.pagina} (${pg.fileName}, p. ${pg.page})`
        : `p. ${s.pagina}`
      : '';
    return (
      <span className="ai-source" title={s.trecho || ''}>
        {where}
        {s.trecho ? ` – “${s.trecho.slice(0, 160)}${s.trecho.length > 160 ? '…' : ''}”` : ''}
      </span>
    );
  };

  const check = (key: string) => (
    <input type="checkbox" checked={!!sel[key]} onChange={(e) => setSel({ ...sel, [key]: e.target.checked })} />
  );

  const fmtProcess = (k: AiProcessKey, v: string | number) =>
    k === 'valorCausa' ? formatBRL(Number(v)) : k.startsWith('data') ? formatDateBR(String(v)) : String(v);

  // ---------------------------------------------------------------------------------------
  return (
    <div className="modal-backdrop" onClick={sending ? undefined : onClose}>
      <div className="modal-panel ai-panel" onClick={(e) => e.stopPropagation()}>
        <div className="ai-head">
          <div>
            <span className="brand-tag">Preenchimento assistido</span>
            <h2 className="section-title" style={{ margin: '2px 0 0' }}>
              <Sparkles size={18} /> Preencher o cálculo com IA
            </h2>
          </div>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} disabled={sending}>
            <X size={15} /> Fechar
          </button>
        </div>

        <ol className="ai-steps">
          {(['DOC', 'SEND', 'REVIEW'] as Step[]).map((s, i) => (
            <li key={s} className={step === s ? 'active' : ''}>
              <span className="ai-step-num">{i + 1}</span>
              {s === 'DOC' ? 'PDF do processo' : s === 'SEND' ? 'Enviar à IA' : 'Conferir e aplicar'}
            </li>
          ))}
        </ol>

        {/* ---------------------------------------------------------------- 1. Documento */}
        {step === 'DOC' && (
          <div>
            <p className="section-subtitle">
              O PDF é lido e convertido em texto <strong>aqui no navegador</strong>. Só as páginas marcadas são enviadas à
              IA, o que economiza tokens. Nos processos longos, a seleção automática marca a capa, a inicial e as páginas
              com sentença, acórdão, planilhas, citação, trânsito, honorários e pagamentos.
            </p>

            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', margin: '12px 0' }}>
              <label className="btn btn-primary" style={{ cursor: 'pointer' }}>
                {reading ? <Loader2 size={15} className="spin" /> : <FileUp size={15} />}
                {pages.length ? 'Trocar PDF' : 'Escolher PDF do processo'}
                <input type="file" accept=".pdf,application/pdf" multiple onChange={handleFiles} style={{ display: 'none' }} />
              </label>
              {reading && <span className="field-hint">{reading}</span>}
              {!reading && pages.length > 0 && (
                <span className="field-hint">
                  {files.join(', ')} · {pages.length} página(s)
                  {emptyPages > 0 && ` · ${emptyPages} sem texto (digitalizadas)`}
                </span>
              )}
            </div>
            {docError && <div className="notice-box">{docError}</div>}

            {pages.length > 0 && (
              <>
                <div className="ai-page-tools">
                  <button type="button" className="btn btn-sm" onClick={() => setSelected(autoSelectPages(pages))}>
                    Seleção automática
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setSelected(new Set(pages.filter((p) => !p.empty).map((p) => p.ref)))}
                  >
                    Todas
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => setSelected(new Set())}>
                    Nenhuma
                  </button>
                  <span className="field-hint">
                    {selected.size} página(s) · ≈ {tokens.toLocaleString('pt-BR')} tokens
                  </span>
                </div>
                <div className="ai-page-list">
                  {pages.map((p) => (
                    <label key={p.ref} className={`ai-page ${p.empty ? 'empty' : ''}`}>
                      <input
                        type="checkbox"
                        disabled={p.empty}
                        checked={selected.has(p.ref)}
                        onChange={() => togglePage(p.ref)}
                      />
                      <span className="ai-page-num">p. {p.ref}</span>
                      <span className="ai-page-snippet">
                        {p.empty ? 'sem texto (digitalizada)' : p.clean.replace(/\s+/g, ' ').slice(0, 110)}
                      </span>
                      <span className="ai-page-tags">
                        {p.tags.slice(0, 4).map((t) => (
                          <span key={t} className="pill">
                            {t}
                          </span>
                        ))}
                      </span>
                    </label>
                  ))}
                </div>
                <label className="checkbox-row" style={{ marginTop: 10 }}>
                  <input type="checkbox" checked={mask} onChange={(e) => setMask(e.target.checked)} />
                  <span>
                    Ocultar CPF, CNPJ, PIS, e-mails e telefones antes de enviar (os documentos das partes ficam em branco e
                    você preenche depois)
                  </span>
                </label>
                {emptyPages > 0 && (
                  <div className="notice-box" style={{ marginTop: 10 }}>
                    {emptyPages} página(s) não têm texto e não serão lidas. Se a sentença ou a planilha estiverem entre
                    elas, use a opção sem chave e anexe o PDF original no chat da IA.
                  </div>
                )}
              </>
            )}

            <div className="ai-foot">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setPdfAttached(true);
                  setMode('PROMPT');
                  setStep('SEND');
                }}
              >
                Vou anexar o PDF direto no chat da IA (pular)
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={selected.size === 0}
                onClick={() => {
                  setPdfAttached(false);
                  setStep('SEND');
                }}
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ---------------------------------------------------------------- 2. Envio */}
        {step === 'SEND' && (
          <div>
            <div className="seg-group" style={{ marginBottom: 14 }}>
              <button
                type="button"
                className={`seg-btn ${mode === 'KEY' ? 'active' : ''}`}
                disabled={pdfAttached}
                onClick={() => setMode('KEY')}
              >
                <KeyRound size={14} /> Com a sua chave (automático)
              </button>
              <button
                type="button"
                className={`seg-btn ${mode === 'PROMPT' ? 'active' : ''}`}
                onClick={() => setMode('PROMPT')}
              >
                <MessageSquareText size={14} /> Sem chave (copiar o prompt)
              </button>
            </div>

            {mode === 'KEY' && (
              <div className="grid-2 ai-key-grid">
                <div>
                  <div className="field">
                    <label>Provedor</label>
                    <select value={cfg.provider} onChange={(e) => changeProvider(e.target.value as AiProviderId)}>
                      {Object.values(AI_PROVIDERS).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  {cfg.provider === 'openai' && (
                    <div className="field">
                      <label>Endereço da API</label>
                      <input
                        type="url"
                        value={cfg.baseUrl}
                        placeholder="https://api.groq.com/openai/v1"
                        onChange={(e) => setCfg((c) => ({ ...c, baseUrl: e.target.value }))}
                      />
                      <span className="field-hint">
                        Exemplos:{' '}
                        {OPENAI_COMPATIBLE_PRESETS.map((x, i) => (
                          <React.Fragment key={x.label}>
                            {i > 0 && ' · '}
                            <a
                              href="#"
                              onClick={(e) => {
                                e.preventDefault();
                                setCfg((c) => ({ ...c, baseUrl: x.baseUrl, models: { ...c.models, openai: x.model } }));
                              }}
                            >
                              {x.label}
                            </a>
                          </React.Fragment>
                        ))}
                      </span>
                    </div>
                  )}
                  <div className="field">
                    <label>Cole aqui a sua chave{provider.keyOptional ? ' (opcional no Ollama)' : ''}</label>
                    <input
                      type="password"
                      autoComplete="off"
                      value={apiKey}
                      placeholder={provider.keyPlaceholder}
                      onChange={(e) => changeKey(e.target.value)}
                    />
                  </div>
                  <label className="checkbox-row" style={{ margin: '-4px 0 12px' }}>
                      <input
                        type="checkbox"
                        checked={cfg.rememberKey}
                        onChange={(e) => {
                          setCfg((c) => ({ ...c, rememberKey: e.target.checked }));
                          setAiKey(cfg.provider, apiKey, e.target.checked);
                        }}
                      />
                      <span>Lembrar a chave neste navegador (desmarcado: some ao fechar a aba)</span>
                  </label>
                  <div className="field">
                    <label>Modelo</label>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        list="ai-model-list"
                        value={model}
                        placeholder={provider.defaultModel || 'nome do modelo'}
                        onChange={(e) => setCfg((c) => ({ ...c, models: { ...c.models, [c.provider]: e.target.value } }))}
                        style={{ flex: 1 }}
                      />
                      <button type="button" className="btn btn-sm" onClick={loadModels}>
                        Carregar modelos
                      </button>
                    </div>
                    <datalist id="ai-model-list">
                      {models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </datalist>
                    {models.length > 0 && (
                      <select
                        value=""
                        onChange={(e) =>
                          e.target.value && setCfg((c) => ({ ...c, models: { ...c.models, [c.provider]: e.target.value } }))
                        }
                        style={{ marginTop: 6 }}
                      >
                        <option value="">Escolher da lista…</option>
                        {models.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    )}
                    {modelsMsg && <span className="field-hint">{modelsMsg}</span>}
                  </div>
                </div>

                <div className="card-tint ai-howto">
                  <strong>Não sabe como obter a chave? É só fazer isto:</strong>
                  <ol>
                    {provider.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                  {provider.keyUrl && (
                    <a className="btn btn-sm" href={provider.keyUrl} target="_blank" rel="noopener noreferrer">
                      <ExternalLink size={13} /> Abrir a página da chave
                    </a>
                  )}
                  <p className="field-hint" style={{ marginTop: 10 }}>
                    A chave fica só neste navegador e vai direto ao provedor, sem passar por nenhum servidor desta
                    calculadora.
                  </p>
                  <p className="field-hint ai-privacy">
                    <AlertTriangle size={13} /> {provider.privacy}
                  </p>
                </div>
              </div>
            )}

            {mode === 'PROMPT' && (
              <div>
                <p className="section-subtitle">
                  Não quer colar a chave? Basta mandar este prompt no seu modelo de preferência (ChatGPT, Claude, Gemini,
                  Copilot…) e colar a resposta logo abaixo.
                </p>
                <label className="checkbox-row" style={{ margin: '8px 0' }}>
                  <input
                    type="checkbox"
                    checked={pdfAttached}
                    disabled={pages.length === 0}
                    onChange={(e) => setPdfAttached(e.target.checked)}
                  />
                  <span>
                    Vou anexar o PDF no chat: o prompt sai sem o texto do processo (bom para PDF digitalizado; o chat faz
                    a leitura das imagens)
                  </span>
                </label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8, alignItems: 'center' }}>
                  <button type="button" className="btn btn-primary btn-sm" onClick={copyPrompt}>
                    {copied ? <Check size={14} /> : <ClipboardCopy size={14} />} {copied ? 'Copiado' : 'Copiar prompt'}
                  </button>
                  <button type="button" className="btn btn-sm" onClick={downloadPrompt}>
                    <Download size={14} /> Baixar como .md
                  </button>
                  <span className="field-hint">
                    ≈ {estimateTokens(prompt).toLocaleString('pt-BR')} tokens
                    {estimateTokens(prompt) > 100000 &&
                      ' · grande para alguns chats gratuitos: se o chat recusar, anexe o .md como arquivo ou reduza as páginas'}
                  </span>
                </div>
                <textarea id="ai-prompt-text" className="ai-textarea" readOnly value={prompt} rows={8} />
                <div className="field" style={{ marginTop: 12 }}>
                  <label>Cole aqui a resposta da IA (o JSON)</label>
                  <textarea
                    className="ai-textarea"
                    rows={8}
                    value={pasted}
                    placeholder='{ "processo": { … }, "parcelas": [ … ] }'
                    onChange={(e) => setPasted(e.target.value)}
                  />
                </div>
              </div>
            )}

            {sendError && (
              <div className="notice-box" style={{ marginTop: 12 }}>
                {sendError}
              </div>
            )}

            <div className="ai-foot">
              <button type="button" className="btn btn-ghost btn-sm" disabled={sending} onClick={() => setStep('DOC')}>
                Voltar
              </button>
              {mode === 'KEY' ? (
                sending ? (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span className="field-hint">
                      <Loader2 size={14} className="spin" /> A IA está lendo o processo (pode levar alguns minutos)…
                    </span>
                    <button type="button" className="btn btn-sm" onClick={() => abortRef.current?.abort()}>
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <button type="button" className="btn btn-primary" onClick={sendToAi}>
                    <Sparkles size={15} /> Enviar para a IA ({provider.short})
                  </button>
                )
              ) : (
                <button type="button" className="btn btn-primary" disabled={!pasted.trim()} onClick={readPasted}>
                  Ler resposta
                </button>
              )}
            </div>
          </div>
        )}

        {/* ---------------------------------------------------------------- 3. Revisão */}
        {step === 'REVIEW' && extraction && (
          <div>
            <div className="notice-box">
              Confira cada item com a página indicada antes de aplicar. A IA <strong>só sugere os dados de entrada</strong>
              : a conta é feita pela calculadora, e tudo continua editável nas abas depois.
            </div>

            {(extraction.alertas.length > 0 || parseWarnings.length > 0 || localWarnings.length > 0) && (
              <div className="ai-alerts">
                <strong>
                  <AlertTriangle size={14} /> Pontos de atenção
                </strong>
                <ul>
                  {extraction.alertas.map((a, i) => (
                    <li key={`a${i}`}>{a}</li>
                  ))}
                  {[...parseWarnings, ...localWarnings].map((a, i) => (
                    <li key={`w${i}`} className="ai-local-warning">
                      {a}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <h3 className="card-title">Processo</h3>
            <table className="dm-table ai-review-table">
              <tbody>
                {(Object.keys(AI_PROCESS_LABELS) as AiProcessKey[]).map((k) => {
                  const v = extraction.processo[k];
                  if (v === null) return null;
                  return (
                    <tr key={k}>
                      <td style={{ width: 28 }}>{check(`processo.${k}`)}</td>
                      <td style={{ width: 190 }}>{AI_PROCESS_LABELS[k]}</td>
                      <td>
                        <strong>{fmtProcess(k, v)}</strong>
                        <div>{sourceRef(extraction.fontesProcesso[k])}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {extraction.partes.length > 0 && (
              <>
                <h3 className="card-title">Partes</h3>
                <table className="dm-table ai-review-table">
                  <tbody>
                    {extraction.partes.map((p, i) => (
                      <tr key={i}>
                        <td style={{ width: 28 }}>{check(`parte.${i}`)}</td>
                        <td style={{ width: 110 }}>
                          <span className="pill">{p.polo === 'EXEQUENTE' ? 'Exequente' : 'Executado'}</span>
                        </td>
                        <td>
                          <strong>{p.nome}</strong>
                          {p.documento && <span className="field-hint"> · {p.documento}</span>}
                          <div>{sourceRef(p)}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}

            <h3 className="card-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Parcelas ({extraction.parcelas.length})</span>
              {extraction.parcelas.length > 1 && (
                <span style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAll('parcela', extraction.parcelas.length, true)}>
                    Marcar todas
                  </button>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAll('parcela', extraction.parcelas.length, false)}>
                    Desmarcar
                  </button>
                </span>
              )}
            </h3>
            {extraction.parcelas.length === 0 ? (
              <p className="field-hint">Nenhuma parcela identificada.</p>
            ) : (
              <div className="table-wrap" style={{ maxHeight: 340, overflowY: 'auto' }}>
                <table className="dm-table ai-review-table">
                  <thead>
                    <tr>
                      <th style={{ width: 28 }}></th>
                      <th>Data</th>
                      <th className="num">Valor nominal</th>
                      <th>Descrição / categoria</th>
                      <th>Juros</th>
                    </tr>
                  </thead>
                  <tbody>
                    {extraction.parcelas.map((p, i) => (
                      <tr key={i} style={{ opacity: sel[`parcela.${i}`] ? 1 : 0.5 }}>
                        <td>{check(`parcela.${i}`)}</td>
                        <td>{formatDateBR(p.data)}</td>
                        <td className="num">
                          {p.categoria === 'ABATIMENTO' ? '− ' : ''}
                          {formatBRL(p.valor)}
                        </td>
                        <td>
                          {p.descricao} <span className="pill">{CATEGORY_LABELS[p.categoria]}</span>
                          <div>{sourceRef(p)}</div>
                        </td>
                        <td className="field-hint">
                          {p.termoInicialJuros
                            ? p.termoInicialJuros === 'CUSTOM' && p.dataInicialJuros
                              ? `desde ${formatDateBR(p.dataInicialJuros)}`
                              : INTEREST_LABELS[p.termoInicialJuros]
                            : 'padrão do regime'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <h3 className="card-title">Critérios, multa e honorários</h3>
            <table className="dm-table ai-review-table">
              <tbody>
                {extraction.regime && (
                  <tr>
                    <td style={{ width: 28 }}>{check('regime')}</td>
                    <td style={{ width: 190 }}>Regime de correção e juros</td>
                    <td>
                      <div className="field" style={{ margin: 0 }}>
                        <select
                          aria-label="Regime de correção e juros"
                          value={extraction.regime.presetId}
                          onChange={(e) => changeRegime(e.target.value)}
                        >
                          <option value={AI_FAZENDA_ID}>Fazenda Pública (devedor e expedição do requisitório)</option>
                          {PRESET_REGIMES.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      {extraction.regime.presetId === AI_FAZENDA_ID && extraction.fazendaPublica && (
                        <div style={{ margin: '10px 0' }}>
                          <FazendaRegimeFields
                            idPrefix="ai-fazenda"
                            value={extraction.fazendaPublica}
                            onChange={(v) =>
                              setExtraction((ex) =>
                                ex?.fazendaPublica ? { ...ex, fazendaPublica: { ...ex.fazendaPublica, ...v } } : ex
                              )
                            }
                          />
                          {regime && <div className="field-hint">{regime.description}</div>}
                        </div>
                      )}
                      {!sel.regime && extraction.fazendaPublica?.aplicavel && (
                        <div className="ai-local-warning">
                          Desmarcado: as parcelas ficam no regime padrão do cálculo, que pode ser o cível.
                        </div>
                      )}
                      {extraction.regime.justificativa && <div className="field-hint">{extraction.regime.justificativa}</div>}
                      <div>{sourceRef(extraction.regime)}</div>
                    </td>
                  </tr>
                )}
                {extraction.multa523 && (
                  <tr>
                    <td>{check('multa523')}</td>
                    <td>Multa do art. 523, § 1º</td>
                    <td>
                      <strong>{extraction.multa523.aplicar ? `Aplicar ${extraction.multa523.percentual}%` : 'Não aplicar'}</strong>
                      {extraction.multa523.justificativa && (
                        <div className="field-hint">{extraction.multa523.justificativa}</div>
                      )}
                      <div>{sourceRef(extraction.multa523)}</div>
                    </td>
                  </tr>
                )}
                {extraction.honorarios.map((f, i) => (
                  <tr key={i}>
                    <td>{check(`honorario.${i}`)}</td>
                    <td>Honorários</td>
                    <td>
                      <strong>
                        {f.modo === 'PERCENTAGE' ? `${f.valor}% ${FEE_BASE_LABELS[f.base]}` : formatBRL(f.valor)}
                      </strong>
                      {f.descricao && <span className="field-hint"> · {f.descricao}</span>}
                      <div>{sourceRef(f)}</div>
                    </td>
                  </tr>
                ))}
                {extraction.fazendaPublica?.aplicavel && (
                  <tr>
                    <td>{check('fazenda')}</td>
                    <td>Fazenda Pública</td>
                    <td>
                      <strong>
                        Verba {extraction.fazendaPublica.natureza === 'REMUNERATORIA' ? 'remuneratória' : 'indenizatória'}
                        {extraction.fazendaPublica.alimentar ? ', de natureza alimentar' : ''}
                      </strong>
                      <div>{sourceRef(extraction.fazendaPublica)}</div>
                    </td>
                  </tr>
                )}
                {!extraction.regime && !extraction.multa523 && extraction.honorarios.length === 0 && (
                  <tr>
                    <td colSpan={3} className="field-hint">
                      Nenhum critério, multa ou honorário identificado: ficam os padrões da calculadora.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            <details style={{ marginTop: 10 }}>
              <summary className="field-hint" style={{ cursor: 'pointer' }}>
                Ver a resposta bruta da IA
              </summary>
              <textarea className="ai-textarea" readOnly rows={8} value={rawResponse} />
            </details>

            <div className="ai-target">
              <label className="checkbox-row">
                <input type="radio" checked={target === 'NEW'} onChange={() => setTarget('NEW')} />
                <span>
                  <strong>Novo cálculo</strong> com estes dados (novo identificador; mantém o seu perfil de responsável)
                </span>
              </label>
              <label className="checkbox-row">
                <input type="radio" checked={target === 'MERGE'} onChange={() => setTarget('MERGE')} />
                <span>
                  <strong>Acrescentar ao cálculo atual</strong> ({currentState.parcels.length} parcela(s)): soma parcelas,
                  partes e honorários e preenche os dados do processo marcados
                </span>
              </label>
            </div>

            {regimePending && (
              <div className="notice-box" style={{ marginTop: 10 }}>
                Escolha o devedor (União ou Estado/DF/Município) no regime da Fazenda Pública para aplicar.
              </div>
            )}

            <div className="ai-foot">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStep('SEND')}>
                Voltar
              </button>
              <button type="button" className="btn btn-primary" disabled={selectedCount === 0 || regimePending} onClick={apply}>
                <Check size={15} /> Aplicar {selectedCount} item(ns) ao cálculo
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
