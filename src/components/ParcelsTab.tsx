import React, { useMemo, useState } from 'react';
import { NumberField } from './NumberField';
import { ClipboardPaste, FileUp, Layers, Plus, Trash2, ArrowUpDown } from 'lucide-react';
import type {
  FazendaPublicaInfo,
  InterestStartMode,
  Parcel,
  ParcelCategory,
  ParcelResult,
  RraResult,
  UpdateRegime,
  PaymentMethod,
} from '../types/calculator';
import { generateBatchSeries, MAX_BATCH, parseSpreadsheetPaste } from '../engine/batchParser';
import { formatBRL, formatDateBR, formatFactor, formatPercent } from '../utils/format';
import { parseMoney } from '../utils/parse';
import { ImportWizard } from './ImportWizard';
import { REAL_START } from '../engine/currency';
import { FazendaPublicaPanel } from './FazendaPublicaPanel';

interface Props {
  parcels: Parcel[];
  parcelResults: ParcelResult[];
  regimes: UpdateRegime[];
  defaultRegimeId: string;
  onChange: (parcels: Parcel[]) => void;
  convertHistoricalCurrency: boolean;
  onToggleCurrency: (v: boolean) => void;
  paymentMethod: PaymentMethod;
  onPaymentMethod: (m: PaymentMethod) => void;
  fazendaPublica: FazendaPublicaInfo;
  onFazendaPublicaChange: (next: FazendaPublicaInfo) => void;
  rra: RraResult;
  baseDate: string;
}

const CATEGORY_LABELS: Record<ParcelCategory, string> = {
  PRINCIPAL: 'Principal',
  DANO_MATERIAL: 'Dano Material',
  DANO_MORAL: 'Dano Moral',
  ALUGUEL_PENSAO: 'Aluguel / Pensão / Prestação',
  CUSTAS_RESSARCIMENTO: 'Custas / Ressarcimento',
  ABATIMENTO: 'Abatimento / Pagamento Parcial',
};

export const ParcelsTab: React.FC<Props> = ({
  parcels,
  parcelResults,
  regimes,
  defaultRegimeId,
  onChange,
  convertHistoricalCurrency,
  onToggleCurrency,
  paymentMethod,
  onPaymentMethod,
  fazendaPublica,
  onFazendaPublicaChange,
  rra,
  baseDate,
}) => {
  const [entryMode, setEntryMode] = useState<'INDIVIDUAL' | 'SERIES' | 'PASTE' | 'FILE'>('INDIVIDUAL');
  const validRegime = (id: string) => (regimes.some((r) => r.id === id) ? id : defaultRegimeId);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkRegimeId, setBulkRegimeId] = useState(defaultRegimeId);

  // Individual form
  const [indDesc, setIndDesc] = useState('');
  const [indCat, setIndCat] = useState<ParcelCategory>('PRINCIPAL');
  const [indDate, setIndDate] = useState('2023-01-10');
  const [indAmount, setIndAmount] = useState('');
  const [indRegimeId, setIndRegimeId] = useState(defaultRegimeId);
  const [indInterestOverride, setIndInterestOverride] = useState<InterestStartMode | ''>('');
  const [indCustomInterest, setIndCustomInterest] = useState('');

  // File import form
  const [fileCat, setFileCat] = useState<ParcelCategory>('PRINCIPAL');
  const [fileRegimeId, setFileRegimeId] = useState(defaultRegimeId);
  const [fileNegAsAbat, setFileNegAsAbat] = useState(true);

  // Series form
  const [serStart, setSerStart] = useState('2023-01-10');
  const [serEnd, setSerEnd] = useState('2024-12-10');
  const [serFreq, setSerFreq] = useState(1);
  const [serAmount, setSerAmount] = useState('1500');
  const [serTemplate, setSerTemplate] = useState('Prestação {MM/AAAA}');
  const [serCat, setSerCat] = useState<ParcelCategory>('ALUGUEL_PENSAO');
  const [serRegimeId, setSerRegimeId] = useState(defaultRegimeId);
  const [serThirteenth, setSerThirteenth] = useState(false);
  const [serAdj, setSerAdj] = useState(0);

  // Paste form
  const [pasteText, setPasteText] = useState('');
  const [pasteCat, setPasteCat] = useState<ParcelCategory>('PRINCIPAL');
  const [pasteRegimeId, setPasteRegimeId] = useState(defaultRegimeId);

  const pastePreview = useMemo(
    () => parseSpreadsheetPaste(pasteText, pasteCat),
    [pasteText, pasteCat]
  );

  const resultMap = useMemo(() => {
    const m = new Map<string, ParcelResult>();
    for (const pr of parcelResults) m.set(pr.parcel.id, pr);
    return m;
  }, [parcelResults]);

  const addIndividual = (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseMoney(indAmount);
    if (!indDate || val === null || val <= 0) return;
    const next: Parcel = {
      id: `p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      description:
        indDesc.trim() || `${CATEGORY_LABELS[indCat]} (${formatDateBR(indDate)})`,
      category: indCat,
      date: indDate,
      amount: val,
      regimeId: validRegime(indRegimeId),
      interestStartOverride: indInterestOverride,
      customInterestDate: indInterestOverride === 'CUSTOM' ? indCustomInterest : undefined,
    };
    onChange([...parcels, next]);
    setIndDesc('');
    setIndAmount('');
  };

  const addSeries = (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseMoney(serAmount);
    if (!serStart || !serEnd || serStart > serEnd || val === null || val <= 0) return;
    const generated = generateBatchSeries({
      startDate: serStart,
      endDate: serEnd,
      frequencyMonths: serFreq,
      amount: val,
      descriptionTemplate: serTemplate,
      category: serCat,
      regimeId: validRegime(serRegimeId),
      includeThirteenth: serThirteenth,
      annualAdjustmentPercent: serAdj,
    });
    if (generated.length > 0) {
      onChange([...parcels, ...generated]);
    }
    if (generated.length >= MAX_BATCH) {
      window.alert(
        `Geradas ${generated.length} parcelas, até ${formatDateBR(generated[generated.length - 1].date)}: é o limite por lote. Gere outro lote para o período restante.`
      );
    }
  };

  const importPaste = () => {
    if (pastePreview.rows.length === 0) return;
    const created: Parcel[] = pastePreview.rows.map((r, i) => ({
      id: `p-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      description: r.description,
      category: r.category,
      date: r.date,
      amount: r.amount,
      regimeId: validRegime(pasteRegimeId),
    }));
    onChange([...parcels, ...created]);
    setPasteText('');
  };

  const updateParcel = (id: string, patch: Partial<Parcel>) => {
    onChange(parcels.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const removeParcel = (id: string) => {
    onChange(parcels.filter((p) => p.id !== id));
    const next = new Set(selectedIds);
    next.delete(id);
    setSelectedIds(next);
  };

  const toggleSelect = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === parcels.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(parcels.map((p) => p.id)));
    }
  };

  const applyBulkRegime = () => {
    if (selectedIds.size === 0) return;
    onChange(
      parcels.map((p) => (selectedIds.has(p.id) ? { ...p, regimeId: validRegime(bulkRegimeId) } : p))
    );
  };

  const deleteSelected = () => {
    if (selectedIds.size === 0) return;
    onChange(parcels.filter((p) => !selectedIds.has(p.id)));
    setSelectedIds(new Set());
  };

  const sortByDate = () => {
    onChange([...parcels].sort((a, b) => a.date.localeCompare(b.date)));
  };

  return (
    <div>
      <div className="section-header">
        <div>
          <h2 className="section-title">Parcelas, Ressarcimentos e Abatimentos</h2>
          <p className="section-subtitle">
            Lance verbas individuais, gere séries periódicas em lote ou cole diretamente do Excel /
            Google Sheets. Cada parcela pode usar um regime próprio de correção e juros.
          </p>
        </div>
      </div>

      <div className="card">
        <div className="subtabs">
          <button
            type="button"
            className={`subtab ${entryMode === 'INDIVIDUAL' ? 'active' : ''}`}
            onClick={() => setEntryMode('INDIVIDUAL')}
          >
            <Plus size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
            Lançamento Individual
          </button>
          <button
            type="button"
            className={`subtab ${entryMode === 'SERIES' ? 'active' : ''}`}
            onClick={() => setEntryMode('SERIES')}
          >
            <Layers size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
            Lote – Série Periódica (Mensal / Anual)
          </button>
          <button
            type="button"
            className={`subtab ${entryMode === 'PASTE' ? 'active' : ''}`}
            onClick={() => setEntryMode('PASTE')}
          >
            <ClipboardPaste size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
            Lote – Colar da Planilha (Excel / CSV)
          </button>
          <button
            type="button"
            className={`subtab ${entryMode === 'FILE' ? 'active' : ''}`}
            onClick={() => setEntryMode('FILE')}
          >
            <FileUp size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
            Importar Arquivo (Excel / PDF de cálculo)
          </button>
        </div>

        {entryMode === 'INDIVIDUAL' && (
          <form onSubmit={addIndividual}>
            <div className="grid-4">
              <div className="field">
                <label>Categoria</label>
                <select
                  value={indCat}
                  onChange={(e) => setIndCat(e.target.value as ParcelCategory)}
                >
                  {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Data (Vencimento / Evento / Desembolso)</label>
                <input
                  type="date"
                  required
                  value={indDate}
                  onChange={(e) => setIndDate(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Valor Original (R$)</label>
                <input
                  type="text"
                  required
                  value={indAmount}
                  onChange={(e) => setIndAmount(e.target.value)}
                  placeholder="Ex.: 15000,00"
                />
              </div>
              <div className="field">
                <label>Descrição</label>
                <input
                  value={indDesc}
                  onChange={(e) => setIndDesc(e.target.value)}
                  placeholder="Ex.: Indenização por danos morais"
                />
              </div>
              <div className="field" style={{ gridColumn: 'span 2' }}>
                <label>Regime de Correção e Juros</label>
                <select
                  value={validRegime(indRegimeId)}
                  onChange={(e) => setIndRegimeId(e.target.value)}
                >
                  {regimes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Marco de Juros (opcional)</label>
                <select
                  value={indInterestOverride}
                  onChange={(e) =>
                    setIndInterestOverride(e.target.value as InterestStartMode | '')
                  }
                >
                  <option value="">Usar padrão do regime</option>
                  <option value="PARCEL_DATE">Data da parcela</option>
                  <option value="CITACAO">Data da citação</option>
                  <option value="AJUIZAMENTO">Data do ajuizamento</option>
                  <option value="TRANSITO">Trânsito em julgado</option>
                  <option value="CUSTOM">Data específica</option>
                </select>
              </div>
              {indInterestOverride === 'CUSTOM' && (
                <div className="field">
                  <label>Juros desde</label>
                  <input type="date" value={indCustomInterest} onChange={(e) => setIndCustomInterest(e.target.value)} />
                </div>
              )}
              <div className="field" style={{ justifyContent: 'flex-end' }}>
                <button type="submit" className="btn btn-primary" style={{ height: 37 }}>
                  <Plus size={15} /> Incluir Parcela
                </button>
              </div>
            </div>
          </form>
        )}

        {entryMode === 'SERIES' && (
          <form onSubmit={addSeries}>
            <div className="grid-4">
              <div className="field">
                <label>Categoria</label>
                <select
                  value={serCat}
                  onChange={(e) => setSerCat(e.target.value as ParcelCategory)}
                >
                  {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Data Inicial</label>
                <input
                  type="date"
                  required
                  value={serStart}
                  onChange={(e) => setSerStart(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Data Final</label>
                <input
                  type="date"
                  required
                  value={serEnd}
                  onChange={(e) => setSerEnd(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Periodicidade</label>
                <select
                  value={serFreq}
                  onChange={(e) => setSerFreq(Number(e.target.value))}
                >
                  <option value={1}>Mensal</option>
                  <option value={2}>Bimestral</option>
                  <option value={3}>Trimestral</option>
                  <option value={6}>Semestral</option>
                  <option value={12}>Anual</option>
                </select>
              </div>
              <div className="field">
                <label>Valor por Parcela (R$)</label>
                <input
                  type="text"
                  required
                  value={serAmount}
                  onChange={(e) => setSerAmount(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Modelo de Descrição</label>
                <input
                  value={serTemplate}
                  onChange={(e) => setSerTemplate(e.target.value)}
                  placeholder="Ex.: Aluguel {MM/AAAA}"
                />
                <span className="field-hint">Use {'{MM/AAAA}'} ou {'{N}'}.</span>
              </div>
              <div className="field">
                <label>Regime de Atualização</label>
                <select
                  value={validRegime(serRegimeId)}
                  onChange={(e) => setSerRegimeId(e.target.value)}
                >
                  {regimes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Reajuste Anual da Série (%)</label>
                <NumberField kind="percent" value={serAdj} onChange={(v) => setSerAdj(v)} />
              </div>
            </div>
            <div
              style={{
                marginTop: 14,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 12,
              }}
            >
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={serThirteenth}
                  onChange={(e) => setSerThirteenth(e.target.checked)}
                />
                <span>Incluir 13º / parcela extra anual em dezembro</span>
              </label>
              <button type="submit" className="btn btn-primary">
                <Layers size={15} /> Gerar Parcelas em Lote
              </button>
            </div>
          </form>
        )}

        {entryMode === 'PASTE' && (
          <div>
            <div className="grid-2" style={{ marginBottom: 12 }}>
              <div className="field">
                <label>Categoria Padrão (valores negativos viram Abatimento)</label>
                <select
                  value={pasteCat}
                  onChange={(e) => setPasteCat(e.target.value as ParcelCategory)}
                >
                  {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Regime de Atualização</label>
                <select
                  value={validRegime(pasteRegimeId)}
                  onChange={(e) => setPasteRegimeId(e.target.value)}
                >
                  {regimes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field">
              <label>Cole as linhas: data, valor e descrição opcional (separados por TAB, ponto e vírgula, vírgula ou espaço)</label>
              <textarea
                rows={6}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={'10/01/2023\t2.500,00\tAluguel jan/2023\n10/02/2023\t2.500,00\tAluguel fev/2023\n15/06/2023\t-1.000,00\tPagamento parcial'}
              />
            </div>
            {pastePreview.errors.length > 0 && (
              <div className="notice-box" style={{ marginTop: 10 }}>
                {pastePreview.errors.slice(0, 4).map((err, i) => (
                  <div key={i}>{err}</div>
                ))}
              </div>
            )}
            <div
              style={{
                marginTop: 12,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span className="field-hint">
                {pastePreview.rows.length} linha(s) pronta(s) para importação.
              </span>
              <button
                type="button"
                className="btn btn-primary"
                disabled={pastePreview.rows.length === 0}
                onClick={importPaste}
              >
                <ClipboardPaste size={15} /> Importar {pastePreview.rows.length} Parcela(s)
              </button>
            </div>
          </div>
        )}

        {entryMode === 'FILE' && (
          <ImportWizard
            valueKind="MONEY"
            valueLabel="valor original"
            importLabel={(n) => `Importar ${n} parcela(s)`}
            hint="Aceita planilhas (.xlsx, .xls, .ods, .csv) e PDFs com camada de texto (demonstrativos do PJe-Calc, de contadorias ou da parte contrária) e o arquivo .PJC do PJe-Calc. As colunas de data, valor e descrição são detectadas automaticamente e podem ser ajustadas; confira a prévia antes de importar."
            extraOptions={
              <div className="grid-3">
                <div className="field">
                  <label>Categoria das parcelas importadas</label>
                  <select value={fileCat} onChange={(e) => setFileCat(e.target.value as ParcelCategory)}>
                    {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Regime de Atualização</label>
                  <select value={validRegime(fileRegimeId)} onChange={(e) => setFileRegimeId(e.target.value)}>
                    {regimes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
                <label className="checkbox-row" style={{ alignSelf: 'end', paddingBottom: 8 }}>
                  <input type="checkbox" checked={fileNegAsAbat} onChange={(e) => setFileNegAsAbat(e.target.checked)} />
                  <span>Valores negativos viram abatimento</span>
                </label>
              </div>
            }
            onImport={(rows) => {
              const stamp = Date.now();
              const created: Parcel[] = rows
                .filter((r) => r.value !== 0)
                .map((r, i) => {
                  const cat: ParcelCategory = r.value < 0 && fileNegAsAbat ? 'ABATIMENTO' : fileCat;
                  return {
                    id: `p-${stamp}-${i}-${Math.random().toString(36).slice(2, 6)}`,
                    description: r.description || `${CATEGORY_LABELS[cat]} ${formatDateBR(r.date)}`,
                    category: cat,
                    date: r.date,
                    amount: Math.abs(r.value),
                    regimeId: validRegime(fileRegimeId),
                  };
                });
              onChange([...parcels, ...created]);
            }}
          />
        )}
      </div>

      {/* Método de dedução dos pagamentos parciais */}
      <div className="card">
        <div className="card-title">Dedução de abatimentos e pagamentos parciais</div>
        <p className="field-hint" style={{ marginTop: 0 }}>
          Lance pagamentos, restituições e valores a deduzir na categoria “Abatimento / Pagamento Parcial”.
          {parcels.some((p) => p.category === 'ABATIMENTO')
            ? ` Há ${parcels.filter((p) => p.category === 'ABATIMENTO').length} abatimento(s) lançado(s).`
            : ''}
        </p>
        <div style={{ display: 'grid', gap: 8 }}>
          <label className="checkbox-row" style={{ alignItems: 'flex-start' }}>
            <input
              type="radio"
              name="payment-method"
              checked={paymentMethod === 'PARALLEL'}
              onChange={() => onPaymentMethod('PARALLEL')}
            />
            <span>
              <strong>Atualização em paralelo</strong> – débito e pagamentos são atualizados até a data-base,
              cada um pelo seu regime, e os pagamentos atualizados são subtraídos do total.
            </span>
          </label>
          <label className="checkbox-row" style={{ alignItems: 'flex-start' }}>
            <input
              type="radio"
              name="payment-method"
              checked={paymentMethod === 'ART_354'}
              onChange={() => onPaymentMethod('ART_354')}
            />
            <span>
              <strong>Imputação na data do pagamento (arts. 354 e 355 do CC)</strong> – em cada pagamento,
              apura-se o débito vencido; o valor quita primeiro os juros vencidos e depois o capital, das
              dívidas mais antigas para as mais recentes. Juros vencidos e não pagos seguem só com correção;
              o capital remanescente segue com correção e juros. Na SELIC englobada, a SELIC acumulada
              conta como juros (art. 406 do CC). Excedente vira crédito do devedor.
            </span>
          </label>
        </div>
      </div>

      <FazendaPublicaPanel
        idPrefix="fp-parcels"
        value={fazendaPublica}
        rra={rra}
        baseDate={baseDate}
        onChange={onFazendaPublicaChange}
      />

      {parcels.some((p) => p.date && p.date < REAL_START) && (
        <div className="notice-box">
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={convertHistoricalCurrency}
              onChange={(e) => onToggleCurrency(e.target.checked)}
            />
            <span>
              Há parcelas anteriores a 01/07/1994. Valores informados na moeda da época (Cr$, Cz$,
              NCz$, CR$...) – converter automaticamente para Real pelas paridades oficiais. Desmarque
              se os valores já estiverem expressos em R$.
            </span>
          </label>
        </div>
      )}

      {/* Lista de parcelas */}
      <div className="card">
        <div className="card-title">
          <span>Parcelas Lançadas ({parcels.length})</span>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {selectedIds.size > 0 && (
              <>
                <select
                  value={validRegime(bulkRegimeId)}
                  onChange={(e) => setBulkRegimeId(e.target.value)}
                  style={{
                    padding: '5px 8px',
                    borderRadius: 6,
                    border: '1px solid var(--dm-line)',
                    background: 'var(--dm-paper)',
                    fontSize: 12,
                  }}
                >
                  {regimes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
                <button type="button" className="btn btn-sm" onClick={applyBulkRegime}>
                  Aplicar regime ({selectedIds.size})
                </button>
                <button type="button" className="btn btn-sm btn-danger" onClick={deleteSelected}>
                  <Trash2 size={13} /> Excluir ({selectedIds.size})
                </button>
              </>
            )}
            <button type="button" className="btn btn-sm" onClick={sortByDate}>
              <ArrowUpDown size={13} /> Ordenar por data
            </button>
          </div>
        </div>

        {parcels.length === 0 ? (
          <p className="section-subtitle">
            Nenhuma parcela lançada ainda. Use o formulário acima para incluir parcelas individuais
            ou em lote.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="dm-table">
              <thead>
                <tr>
                  <th style={{ width: 32 }}>
                    <input
                      type="checkbox"
                      checked={selectedIds.size === parcels.length && parcels.length > 0}
                      onChange={toggleSelectAll}
                    />
                  </th>
                  <th>Data</th>
                  <th>Categoria</th>
                  <th>Descrição</th>
                  <th>Regime</th>
                  <th className="num">Original</th>
                  <th className="num">Fator</th>
                  <th className="num">Corrigido</th>
                  <th className="num">Juros</th>
                  <th className="num">Subtotal</th>
                  <th style={{ width: 40 }}></th>
                </tr>
              </thead>
              <tbody>
                {parcels.map((p) => {
                  const res = resultMap.get(p.id);
                  const isAbat = p.category === 'ABATIMENTO';
                  return (
                    <tr key={p.id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selectedIds.has(p.id)}
                          onChange={() => toggleSelect(p.id)}
                        />
                      </td>
                      <td>
                        <input
                          type="date"
                          value={p.date}
                          onChange={(e) => updateParcel(p.id, { date: e.target.value })}
                          style={{
                            border: '1px solid transparent',
                            background: 'transparent',
                            padding: '2px 4px',
                            width: 128,
                          }}
                        />
                      </td>
                      <td>
                        <select
                          value={p.category}
                          onChange={(e) => updateParcel(p.id, { category: e.target.value as ParcelCategory })}
                          className={`pill-select ${isAbat ? 'pill-negative' : ''}`}
                        >
                          {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                            <option key={k} value={k}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input
                          value={p.description}
                          onChange={(e) => updateParcel(p.id, { description: e.target.value })}
                          style={{
                            border: '1px solid transparent',
                            background: 'transparent',
                            width: '100%',
                            minWidth: 150,
                          }}
                        />
                      </td>
                      <td>
                        <select
                          value={validRegime(p.regimeId)}
                          onChange={(e) => updateParcel(p.id, { regimeId: e.target.value })}
                          style={{
                            border: '1px solid var(--dm-line)',
                            background: 'var(--dm-paper)',
                            borderRadius: 6,
                            padding: '4px 6px',
                            fontSize: 12,
                            maxWidth: 210,
                          }}
                        >
                          {regimes.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="num">
                        <NumberField
                          kind="money"
                          value={p.amount}
                          onChange={(v) => updateParcel(p.id, { amount: Math.abs(v) })}
                          style={{
                            width: 105,
                            textAlign: 'right',
                            border: '1px solid var(--dm-line)',
                            borderRadius: 6,
                            padding: '4px 6px',
                            background: 'var(--dm-paper)',
                          }}
                        />
                        {res && res.originalCurrency !== 'R$' && (
                          <div className="field-hint" title={`Convertido para Real: ${formatBRL(res.amountInReais)}`}>
                            {res.originalCurrency} → {formatBRL(res.amountInReais)}
                          </div>
                        )}
                      </td>
                      <td className="num">{res ? formatFactor(res.correctionFactor) : '–'}</td>
                      <td className="num">{res ? formatBRL(res.correctedAmount) : '–'}</td>
                      <td className="num">
                        {res ? (
                          <span title={formatPercent(res.totalInterestRatePercent, 2)}>
                            {formatBRL(res.interestAmount + res.compensatoryAmount)}
                          </span>
                        ) : (
                          '–'
                        )}
                      </td>
                      <td className={`num ${isAbat ? '' : 'money'}`}>
                        {res
                          ? isAbat
                            ? `− ${formatBRL(res.subtotal)}`
                            : formatBRL(res.subtotal)
                          : '–'}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost btn-danger"
                          onClick={() => removeParcel(p.id)}
                          title="Excluir parcela"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
