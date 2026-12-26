import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Cloud,
  Database,
  FileSpreadsheet,
  FileText,
  Moon,
  Scale,
  SlidersHorizontal,
  Sparkles,
  Sun,
  RotateCcw,
} from 'lucide-react';
import type { CalculationState, IndicesDatabase } from './types/calculator';
import { copyFromCloud, createInitialState, duplicateWithNewId, normalizeState } from './engine/state';
import {
  calcIdFromText,
  contentHash,
  generateCalcId,
  deleteFromCloud,
  forgetRecent,
  loadFromCloud,
  rememberRecent,
  saveToCloud,
} from './utils/cloudCalc';
import { getSavedGitHubToken } from './utils/gistSync';
import { printTitle } from './engine/exporters';
import { missingInterestStartWarnings, runCalculation } from './engine/calculator';
import { formatBRL } from './utils/format';
import { CaseInfoTab } from './components/CaseInfoTab';
import { RegimesTab } from './components/RegimesTab';
import { ParcelsTab } from './components/ParcelsTab';
import { FinesFeesTab } from './components/FinesFeesTab';
import { ReportTab } from './components/ReportTab';
import { CloudIndicesModal } from './components/CloudIndicesModal';
import { FeeHighlightPanel } from './components/FeeHighlightPanel';
import { StartScreen } from './components/StartScreen';
import { creditoDoPjc, haPjcParaCreditos, retirarParaCreditos } from './trabalhista/pjcPassagem';
import { AiWizard } from './components/AiWizard';

const STORAGE_KEY = 'calculadora_juridica_state_v1';
/** Chave usada até dez/2026: lida uma vez, para não perder o cálculo em andamento */
const LEGACY_STORAGE_KEY = 'calc_jur_davi_state_v1';
const START_SEEN_KEY = 'calc_jur_start_seen';

/** A tela de entrada aparece uma vez por sessão, salvo quando se abre um cálculo pelo link. */
function shouldShowStart(): boolean {
  if (haPjcParaCreditos(sessionStorage)) return false;
  if (/[#&]c=/.test(window.location.hash)) return false;
  try {
    return sessionStorage.getItem(START_SEEN_KEY) !== '1';
  } catch {
    return true;
  }
}

/** Reatribui ao regime padrão parcelas e verbas cujo regime deixou de existir. */
function reconcileRegimes(state: CalculationState): CalculationState {
  const ids = new Set(state.regimes.map((r) => r.id));
  const def = ids.has(state.defaultRegimeId) ? state.defaultRegimeId : state.regimes[0]?.id;
  const fix = (id?: string) => (id && ids.has(id) ? id : def);
  return {
    ...state,
    defaultRegimeId: def,
    parcels: state.parcels.map((p) => (ids.has(p.regimeId) ? p : { ...p, regimeId: def })),
    fines: state.fines.map((f) => (f.regimeId && !ids.has(f.regimeId) ? { ...f, regimeId: fix(f.regimeId) } : f)),
    fees: state.fees.map((f) => (f.regimeId && !ids.has(f.regimeId) ? { ...f, regimeId: fix(f.regimeId) } : f)),
  };
}

type TabKey = 'CASE' | 'REGIMES' | 'PARCELS' | 'FINES_FEES' | 'REPORT';

export default function App() {
  const [state, setState] = useState<CalculationState>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
      if (raw) {
        return normalizeState(JSON.parse(raw));
      }
    } catch {
      // ignora estado corrompido
    }
    return createInitialState();
  });

  const [db, setDb] = useState<IndicesDatabase | null>(null);
  const [dbError, setDbError] = useState<string>('');
  const [activeTab, setActiveTab] = useState<TabKey>('PARCELS');
  const [modalMode, setModalMode] = useState<'CLOUD' | 'INDICES' | null>(null);
  const [showStart, setShowStart] = useState<boolean>(shouldShowStart);
  const [aiOpen, setAiOpen] = useState(false);

  const leaveStart = () => {
    setShowStart(false);
    try {
      sessionStorage.setItem(START_SEEN_KEY, '1');
    } catch {
      // sem armazenamento
    }
  };
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('calc_jur_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // sem armazenamento
    }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  // Verbas de um .PJC contra a Fazenda Pública, vindas da página do cálculo trabalhista
  useEffect(() => {
    const pjc = retirarParaCreditos(sessionStorage);
    if (!pjc) return;
    if (state.parcels.length > 0 && !window.confirm('Abrir as verbas do .PJC? O cálculo de créditos que está neste navegador será substituído.')) return;
    const novo = creditoDoPjc(pjc);
    setState(novo);
    setActiveTab('REGIMES');
    setCloudMsg(
      `${novo.parcels.length} parcelas trazidas do .PJC, no regime “${novo.regimes[0].name}”. ` +
        'O ente devedor foi suposto pelo nome da parte. Confira o critério e a expedição do requisitório nesta aba. INSS, imposto de renda e honorários não vieram.'
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('calc_jur_theme', theme);
    } catch {
      // sem armazenamento
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // ignora quota
    }
  }, [state]);

  useEffect(() => {
    fetch('./data/indices.json', { cache: 'no-cache' })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data: IndicesDatabase) => setDb(data))
      .catch((err) => setDbError(`Não foi possível carregar os índices oficiais: ${err.message}`));
  }, []);

  const result = useMemo(() => runCalculation(state, db), [state, db]);

  // ---- Identificador e nuvem -------------------------------------------------------------
  const stateRef = useRef(state);
  stateRef.current = state;
  const [cloudMsg, setCloudMsg] = useState('');
  const hash = useMemo(() => contentHash(state), [state]);
  const cloudStatus: 'NEVER' | 'SAVED' | 'DIRTY' = !state.cloudSavedAt
    ? 'NEVER'
    : hash === state.cloudSavedHash
      ? 'SAVED'
      : 'DIRTY';

  /**
   * Salva na nuvem. Versões salvas não mudam: se este cálculo já foi salvo e foi alterado depois,
   * a gravação sai com novo identificador, que aponta para o anterior como origem.
   */
  const saveCloud = useCallback(async (): Promise<string> => {
    const token = getSavedGitHubToken();
    if (!token) throw new Error('Configure o token do GitHub em "Salvar / Nuvem".');
    const cur = stateRef.current;
    if (cur.cloudSavedAt && contentHash(cur) === cur.cloudSavedHash) return cur.calcId;
    const isNewVersion = !!cur.cloudSavedAt;
    const snap: CalculationState = isNewVersion
      ? { ...cur, calcId: generateCalcId(), basedOn: { id: cur.calcId, savedAt: cur.cloudSavedAt } }
      : cur;
    const savedAt = new Date().toISOString();
    const { cloudSavedHash: _h, ...rest } = snap;
    await saveToCloud(token, snap.calcId, { ...rest, cloudSavedAt: savedAt, updatedAt: savedAt });
    const savedHash = contentHash(snap);
    rememberRecent(snap);
    setState((s) => ({
      ...s,
      calcId: snap.calcId,
      basedOn: snap.basedOn,
      cloudSavedAt: savedAt,
      cloudSavedHash: savedHash,
    }));
    return snap.calcId;
  }, []);

  const openFromCloud = useCallback(async (input: string): Promise<boolean> => {
    const id = calcIdFromText(input);
    if (!id) throw new Error('Identificador inválido: são 16 caracteres (ex.: 7KQ2-M9XD-4TPA-3VRH).');
    const raw = await loadFromCloud(id, getSavedGitHubToken() || undefined);
    const cur = stateRef.current;
    const curDirty = !cur.cloudSavedAt || contentHash(cur) !== cur.cloudSavedHash;
    if (cur.calcId !== id && cur.parcels.length > 0 && curDirty) {
      const ok = window.confirm(
        `Abrir o cálculo ${id}? O cálculo atual (${cur.calcId}) tem alterações não salvas na nuvem e será substituído neste navegador.`
      );
      if (!ok) return false;
    }
    // Abre sempre uma cópia: novo identificador, o original na nuvem fica intacto
    const copy = reconcileRegimes(copyFromCloud(raw, id));
    setState(copy);
    rememberRecent({ ...copy, calcId: id });
    return true;
  }, []);

  // Link com identificador (…#c=XXXX-XXXX-XXXX-XXXX): abre o cálculo salvo
  useEffect(() => {
    const handle = async () => {
      if (!/[#&]c=/.test(window.location.hash)) return;
      const text = window.location.hash;
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      setCloudMsg('Abrindo o cálculo salvo na nuvem…');
      try {
        const ok = await openFromCloud(text);
        setCloudMsg(
          ok
            ? `Aberta uma cópia do cálculo ${calcIdFromText(text)}, com novo identificador. O original permanece inalterado.`
            : ''
        );
        if (ok) setActiveTab('REPORT');
      } catch (e: any) {
        setCloudMsg(e.message || 'Falha ao abrir o cálculo.');
      }
    };
    handle();
    window.addEventListener('hashchange', handle);
    return () => window.removeEventListener('hashchange', handle);
  }, [openFromCloud]);

  // Título da janela = nome sugerido do PDF e cabeçalho da impressão: nunca leva dados não autorizados
  useEffect(() => {
    const original = document.title;
    const before = () => {
      document.title = printTitle(stateRef.current, stateRef.current.exportOptions);
    };
    const after = () => {
      document.title = original;
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);

  const handleReset = () => {
    const warn =
      cloudStatus === 'SAVED'
        ? `O cálculo atual continua disponível pelo identificador ${state.calcId}.`
        : 'O cálculo atual não está salvo na nuvem e será perdido neste navegador.';
    if (window.confirm(`Iniciar um novo cálculo em branco (com novo identificador)? ${warn}`)) {
      setState(createInitialState());
    }
  };

  const aiWizard = aiOpen && (
    <AiWizard
      currentState={state}
      currentSaved={cloudStatus === 'SAVED'}
      onApply={(next, summary) => {
        setState(reconcileRegimes(next));
        setAiOpen(false);
        leaveStart();
        setActiveTab('CASE');
        setCloudMsg(summary);
      }}
      onClose={() => setAiOpen(false)}
    />
  );

  if (showStart) {
    const hasCurrent = state.parcels.length > 0 || !!state.caseInfo.processNumber;
    return (
      <>
        <StartScreen
          hasCurrent={hasCurrent}
          currentLabel={`${state.title} (${state.parcels.length} parcela(s))`}
          onManual={leaveStart}
          onAi={() => setAiOpen(true)}
        />
        {aiWizard}
      </>
    );
  }

  return (
    <div className="app-shell">
      {/* Barra superior */}
      <header className="topbar no-print">
        <div className="topbar-inner">
          <div className="brand-block">
            <span className="brand-tag">Correção monetária · Juros · Honorários</span>
            <h1 className="brand-title">Calculadora Jurídica – Atualização de Créditos</h1>
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className="btn btn-sm calc-id-chip"
              onClick={() => setModalMode('CLOUD')}
              title={
                cloudStatus === 'SAVED'
                  ? `Salvo na nuvem em ${new Date(state.cloudSavedAt!).toLocaleString('pt-BR')}`
                  : cloudStatus === 'DIRTY'
                    ? 'Alterado após o salvamento; ao salvar, gera nova versão com novo identificador'
                    : 'Ainda não salvo na nuvem'
              }
            >
              <span className={`dot ${cloudStatus === 'SAVED' ? 'saved' : cloudStatus === 'DIRTY' ? 'dirty' : ''}`} />
              <span className="calc-id-code">{state.calcId}</span>
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setAiOpen(true)}
              title="Ler o PDF do processo e sugerir os dados do cálculo"
            >
              <Sparkles size={14} /> Preencher com IA
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setModalMode('INDICES')}
              title="Ver índices oficiais BCB/IBGE carregados"
            >
              <Database size={14} />
              Índices BCB/IBGE
              {db?.meta && <span className="tab-badge">{Object.keys(db.meta).length}</span>}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ink"
              onClick={() => setModalMode('CLOUD')}
            >
              <Cloud size={14} /> Salvar / Nuvem
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleReset}
              title="Novo cálculo em branco"
            >
              <RotateCcw size={14} /> Novo
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              title="Alternar tema claro/escuro"
            >
              {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
            </button>
          </div>
        </div>
      </header>

      {/* Faixa de KPIs ao vivo */}
      <div className="summary-strip no-print">
        <div className="summary-strip-inner">
          <div className="kpi-item">
            <span className="kpi-label">Principal + Juros</span>
            <span className="kpi-value">{formatBRL(result.principalTotal)}</span>
          </div>
          <div className="kpi-item">
            <span className="kpi-label">Ressarcimentos / Custas</span>
            <span className="kpi-value">{formatBRL(result.custasTotal)}</span>
          </div>
          <div className="kpi-item">
            <span className="kpi-label">Multas Processuais</span>
            <span className="kpi-value">{formatBRL(result.totalFines)}</span>
          </div>
          <div className="kpi-item">
            <span className="kpi-label">Honorários (Executado)</span>
            <span className="kpi-value">{formatBRL(result.totalFeesExecutado)}</span>
          </div>
          <div className="kpi-item">
            <span className="kpi-label">Total Geral do Débito</span>
            <span className="kpi-value money-accent">
              {formatBRL(result.grandTotalExecutado)}
            </span>
          </div>
        </div>
      </div>

      {/* Abas */}
      <nav className="nav-tabs no-print">
        <button
          type="button"
          className={`nav-tab ${activeTab === 'CASE' ? 'active' : ''}`}
          onClick={() => setActiveTab('CASE')}
        >
          <FileText size={15} /> 1. Processo e Partes
        </button>
        <button
          type="button"
          className={`nav-tab ${activeTab === 'REGIMES' ? 'active' : ''}`}
          onClick={() => setActiveTab('REGIMES')}
        >
          <SlidersHorizontal size={15} /> 2. Correção e Juros
          <span className="tab-badge">{state.regimes.length}</span>
        </button>
        <button
          type="button"
          className={`nav-tab ${activeTab === 'PARCELS' ? 'active' : ''}`}
          onClick={() => setActiveTab('PARCELS')}
        >
          <FileSpreadsheet size={15} /> 3. Parcelas e Custas
          <span className="tab-badge">{state.parcels.length}</span>
        </button>
        <button
          type="button"
          className={`nav-tab ${activeTab === 'FINES_FEES' ? 'active' : ''}`}
          onClick={() => setActiveTab('FINES_FEES')}
        >
          <Scale size={15} /> 4. Multas e Honorários
        </button>
        <button
          type="button"
          className={`nav-tab ${activeTab === 'REPORT' ? 'active' : ''}`}
          onClick={() => setActiveTab('REPORT')}
        >
          <FileText size={15} /> 5. Demonstrativo / PDF
          {result.warnings.length > 0 && (
            <span className="tab-badge" title="Avisos para conferir antes de emitir">
              {result.warnings.length} {result.warnings.length === 1 ? 'aviso' : 'avisos'}
            </span>
          )}
        </button>
      </nav>

      {/* Conteúdo */}
      <main className="main-content">
        {dbError && <div className="notice-box no-print">{dbError}</div>}
        {activeTab !== 'REPORT' &&
          missingInterestStartWarnings(state).map((aviso) => (
            <div key={aviso} className="notice-box no-print" role="status">
              {aviso}{' '}
              {activeTab !== 'CASE' && (
                <button type="button" className="btn btn-sm" onClick={() => setActiveTab('CASE')}>
                  Informar a data
                </button>
              )}
            </div>
          ))}
        {cloudMsg && (
          <div className="notice-box no-print" style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <span>{cloudMsg}</span>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setCloudMsg('')}>
              Fechar
            </button>
          </div>
        )}

        {activeTab === 'CASE' && (
          <CaseInfoTab
            title={state.title}
            onTitleChange={(title) => setState((s) => ({ ...s, title }))}
            caseInfo={state.caseInfo}
            onChange={(caseInfo) => setState((s) => ({ ...s, caseInfo }))}
            responsible={state.responsible}
            onResponsibleChange={(responsible) => setState((s) => ({ ...s, responsible }))}
            fazendaPublica={state.fazendaPublica}
            onFazendaPublicaChange={(fazendaPublica) => setState((s) => ({ ...s, fazendaPublica }))}
            rra={result.rra}
          />
        )}

        {activeTab === 'REGIMES' && (
          <RegimesTab
            regimes={state.regimes}
            defaultRegimeId={state.defaultRegimeId}
            onChange={(regimes, defaultRegimeId) =>
              setState((s) => reconcileRegimes({ ...s, regimes, defaultRegimeId }))
            }
            db={db}
            customSeries={state.customSeries}
            onChangeCustomSeries={(customSeries) => setState((s) => ({ ...s, customSeries }))}
          />
        )}

        {activeTab === 'PARCELS' && (
          <ParcelsTab
            parcels={state.parcels}
            parcelResults={result.parcelResults}
            regimes={state.regimes}
            defaultRegimeId={state.defaultRegimeId}
            onChange={(parcels) => setState((s) => ({ ...s, parcels }))}
            convertHistoricalCurrency={state.convertHistoricalCurrency}
            onToggleCurrency={(v) => setState((s) => ({ ...s, convertHistoricalCurrency: v }))}
            paymentMethod={state.paymentMethod}
            onPaymentMethod={(paymentMethod) => setState((s) => ({ ...s, paymentMethod }))}
            fazendaPublica={state.fazendaPublica}
            onFazendaPublicaChange={(fazendaPublica) => setState((s) => ({ ...s, fazendaPublica }))}
            rra={result.rra}
            baseDate={state.caseInfo.baseDate}
          />
        )}

        {activeTab === 'FINES_FEES' && (
          <FinesFeesTab
            fines={state.fines}
            fees={state.fees}
            finesResults={result.finesResults}
            feesResults={result.feesResults}
            regimes={state.regimes}
            defaultRegimeId={state.defaultRegimeId}
            onChangeFines={(fines) => setState((s) => ({ ...s, fines }))}
            onChangeFees={(fees) => setState((s) => ({ ...s, fees }))}
            caseInfo={state.caseInfo}
            onChangeCaseInfo={(caseInfo) => setState((s) => ({ ...s, caseInfo }))}
            db={db}
            customSeries={state.customSeries}
          />
        )}
        {activeTab === 'FINES_FEES' && (
          <FeeHighlightPanel
            highlights={state.feeHighlights}
            onChange={(feeHighlights) => setState((s) => ({ ...s, feeHighlights }))}
            parcelResults={result.parcelResults}
            finesResults={result.finesResults}
            highlightResults={result.highlightResults}
            creditorCredit={result.creditorCredit}
            creditorNet={result.creditorNet}
          />
        )}

        {activeTab === 'REPORT' && (
          <ReportTab
            state={state}
            result={result}
            db={db}
            onExportOptionsChange={(exportOptions) => setState((s) => ({ ...s, exportOptions }))}
            onSaveCloud={saveCloud}
          />
        )}
      </main>

      {modalMode && (
        <CloudIndicesModal
          mode={modalMode}
          state={state}
          db={db}
          onImportState={(next) => {
            setState(reconcileRegimes(next));
            setModalMode(null);
          }}
          cloudStatus={cloudStatus}
          onSaveCloud={saveCloud}
          onOpenCloud={async (text) => {
            const ok = await openFromCloud(text);
            if (ok) {
              setModalMode(null);
              setCloudMsg(
                `Aberta uma cópia do cálculo ${calcIdFromText(text)}, com novo identificador. O original permanece inalterado.`
              );
            }
          }}
          onDuplicate={() => {
            setState((s) => duplicateWithNewId(s));
          }}
          onDeleteCloud={async () => {
            const token = getSavedGitHubToken();
            if (!token) throw new Error('Configure o token do GitHub.');
            const removed = await deleteFromCloud(token, stateRef.current.calcId);
            forgetRecent(stateRef.current.calcId);
            setState((s) => ({ ...s, cloudSavedAt: undefined, cloudSavedHash: undefined }));
            return removed;
          }}
          onClose={() => setModalMode(null)}
        />
      )}
      {aiWizard}
    </div>
  );
}
