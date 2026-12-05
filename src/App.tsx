import React, { useEffect, useMemo, useState } from 'react';
import {
  Cloud,
  Database,
  FileSpreadsheet,
  FileText,
  Moon,
  Scale,
  SlidersHorizontal,
  Sun,
  RotateCcw,
} from 'lucide-react';
import type { CalculationState, IndicesDatabase } from './types/calculator';
import { PRESET_REGIMES, cloneRegime } from './engine/presets';
import { runCalculation } from './engine/calculator';
import { formatBRL, todayISO } from './utils/format';
import { CaseInfoTab } from './components/CaseInfoTab';
import { RegimesTab } from './components/RegimesTab';
import { ParcelsTab } from './components/ParcelsTab';
import { FinesFeesTab } from './components/FinesFeesTab';
import { ReportTab } from './components/ReportTab';
import { CloudIndicesModal } from './components/CloudIndicesModal';

const STORAGE_KEY = 'calc_jur_davi_state_v1';

function createInitialState(): CalculationState {
  const civelRegime = cloneRegime(PRESET_REGIMES[0], 'reg-civel-padrao');
  const custasRegime = cloneRegime(PRESET_REGIMES[3], 'reg-custas-inpc');

  return {
    id: `calc-${Date.now()}`,
    title: 'Novo Cálculo Jurídico',
    updatedAt: new Date().toISOString(),
    caseInfo: {
      processNumber: '',
      court: '',
      phase: 'Cumprimento de Sentença',
      baseDate: todayISO(),
      filingDate: '',
      citationDate: '',
      judgmentDate: '',
      finalityDate: '',
      caseValue: 0,
      caseValueDate: '',
      notes: '',
      parties: [
        { id: 'party-1', name: '', document: '', role: 'EXEQUENTE' },
        { id: 'party-2', name: '', document: '', role: 'EXECUTADO' },
      ],
    },
    regimes: [civelRegime, custasRegime],
    defaultRegimeId: civelRegime.id,
    parcels: [],
    fines: [
      {
        id: 'fine-523',
        name: 'Multa do art. 523, § 1º, do CPC (10%)',
        type: 'ART_523_CPC',
        enabled: false,
        rateOrAmount: 10,
        base: 'CONDENACAO_LIQUIDA',
      },
    ],
    fees: [
      {
        id: 'fee-conhecimento',
        name: 'Honorários sucumbenciais – fase de conhecimento (10%)',
        enabled: true,
        mode: 'PERCENTAGE',
        rateOrAmount: 10,
        base: 'CONDENACAO_TOTAL',
        splits: [
          {
            id: 'sp-1',
            partyName: 'Executado',
            role: 'EXECUTADO',
            sharePercent: 100,
          },
        ],
      },
    ],
  };
}

type TabKey = 'CASE' | 'REGIMES' | 'PARCELS' | 'FINES_FEES' | 'REPORT';

export default function App() {
  const [state, setState] = useState<CalculationState>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CalculationState;
        if (parsed && parsed.caseInfo && Array.isArray(parsed.regimes)) {
          return parsed;
        }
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
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('calc_jur_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('calc_jur_theme', theme);
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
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

  const handleReset = () => {
    if (window.confirm('Limpar o cálculo atual e iniciar uma nova conta em branco?')) {
      setState(createInitialState());
    }
  };

  return (
    <div className="app-shell">
      {/* Barra superior */}
      <header className="topbar no-print">
        <div className="topbar-inner">
          <div className="brand-block">
            <span className="brand-tag">Davi Guimarães Mendes · Advocacia</span>
            <h1 className="brand-title">Calculadora Jurídica – Atualização de Créditos</h1>
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setModalMode('INDICES')}
              title="Ver índices oficiais BCB/IBGE carregados"
            >
              <Database size={14} />
              Índices BCB/IBGE
              {db?.meta?.IPCA?.lastMonth && (
                <span className="tab-badge">{db.meta.IPCA.lastMonth}</span>
              )}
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
        </button>
      </nav>

      {/* Conteúdo */}
      <main className="main-content">
        {dbError && <div className="notice-box no-print">{dbError}</div>}

        {activeTab === 'CASE' && (
          <CaseInfoTab
            title={state.title}
            onTitleChange={(title) => setState((s) => ({ ...s, title }))}
            caseInfo={state.caseInfo}
            onChange={(caseInfo) => setState((s) => ({ ...s, caseInfo }))}
          />
        )}

        {activeTab === 'REGIMES' && (
          <RegimesTab
            regimes={state.regimes}
            defaultRegimeId={state.defaultRegimeId}
            onChange={(regimes, defaultRegimeId) =>
              setState((s) => ({ ...s, regimes, defaultRegimeId }))
            }
          />
        )}

        {activeTab === 'PARCELS' && (
          <ParcelsTab
            parcels={state.parcels}
            parcelResults={result.parcelResults}
            regimes={state.regimes}
            defaultRegimeId={state.defaultRegimeId}
            onChange={(parcels) => setState((s) => ({ ...s, parcels }))}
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
          />
        )}

        {activeTab === 'REPORT' && <ReportTab state={state} result={result} db={db} />}
      </main>

      {modalMode && (
        <CloudIndicesModal
          mode={modalMode}
          state={state}
          db={db}
          onImportState={(next) => {
            setState(next);
            setModalMode(null);
          }}
          onClose={() => setModalMode(null)}
        />
      )}
    </div>
  );
}
