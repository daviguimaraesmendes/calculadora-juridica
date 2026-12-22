import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type {
  FeeHighlight,
  FeeHighlightResult,
  FineResult,
  ParcelResult,
} from '../types/calculator';
import { formatBRL, formatDateBR } from '../utils/format';
import { NumberField } from './NumberField';

interface Props {
  highlights: FeeHighlight[];
  onChange: (next: FeeHighlight[]) => void;
  parcelResults: ParcelResult[];
  finesResults: FineResult[];
  highlightResults: FeeHighlightResult[];
  creditorCredit: number;
  creditorNet: number;
}

/** Formata CPF (11 dígitos) ou CNPJ (14 dígitos); outros textos ficam como digitados. */
export function formatCpfCnpj(raw: string): string {
  const d = (raw || '').replace(/\D/g, '');
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  // CNPJ alfanumérico: 12 posições com letras ou números e 2 dígitos verificadores
  const a = (raw || '').toUpperCase().replace(/[.\-/\s]/g, '');
  if (/^[0-9A-Z]{12}\d{2}$/.test(a)) return a.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');
  return raw;
}

const CATEGORY_SHORT: Record<string, string> = {
  PRINCIPAL: 'Principal',
  DANO_MATERIAL: 'Dano material',
  DANO_MORAL: 'Dano moral',
  ALUGUEL_PENSAO: 'Aluguel / pensão',
  CUSTAS_RESSARCIMENTO: 'Custas / ressarcimento',
  ABATIMENTO: 'Abatimento',
};

export const FeeHighlightPanel: React.FC<Props> = ({
  highlights,
  onChange,
  parcelResults,
  finesResults,
  highlightResults,
  creditorCredit,
  creditorNet,
}) => {
  const allParcelIds = parcelResults.map((p) => p.parcel.id);
  const allFineIds = finesResults.map((f) => f.fine.id);

  const update = (id: string, patch: Partial<FeeHighlight>) =>
    onChange(highlights.map((h) => (h.id === id ? { ...h, ...patch } : h)));

  const add = () =>
    onChange([
      ...highlights,
      {
        id: `dest-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        enabled: true,
        holderName: '',
        holderDocument: '',
        percent: 30,
        scope: 'ALL',
        parcelIds: allParcelIds,
        fineIds: allFineIds,
      },
    ]);

  const toggleId = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  return (
    <div style={{ marginTop: 28 }}>
      <div className="section-header">
        <div>
          <h2 className="section-title">Destaque de Honorários Contratuais</h2>
          <p className="section-subtitle">
            Reserva parte do crédito do exequente para pagamento direto ao advogado ou escritório (art. 22,
            § 4º, da Lei 8.906/1994). Não altera o total do débito: apenas reparte o crédito.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={add}>
          <Plus size={15} /> Adicionar destaque
        </button>
      </div>

      {highlights.length === 0 ? (
        <p className="section-subtitle">Nenhum destaque de honorários contratuais.</p>
      ) : (
        highlights.map((h) => {
          const res = highlightResults.find((r) => r.highlight.id === h.id);
          return (
            <div key={h.id} className="card" style={{ opacity: h.enabled ? 1 : 0.6 }}>
              <div className="card-title">
                <label className="checkbox-row">
                  <input type="checkbox" checked={h.enabled} onChange={(e) => update(h.id, { enabled: e.target.checked })} />
                  <span>Destaque – {h.holderName || 'titular não informado'}</span>
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span className="money">{res ? formatBRL(res.amount) : 'R$ 0,00'}</span>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost btn-danger"
                    onClick={() => {
                      if (window.confirm('Remover este destaque de honorários?')) onChange(highlights.filter((x) => x.id !== h.id));
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>

              <div className="grid-3">
                <div className="field">
                  <label>Advogado(a) / escritório titular</label>
                  <input
                    value={h.holderName}
                    onChange={(e) => update(h.id, { holderName: e.target.value })}
                    placeholder="Nome ou razão social"
                  />
                </div>
                <div className="field">
                  <label>CPF / CNPJ do titular</label>
                  <input
                    value={h.holderDocument}
                    onChange={(e) => update(h.id, { holderDocument: e.target.value })}
                    onBlur={(e) => update(h.id, { holderDocument: formatCpfCnpj(e.target.value) })}
                    placeholder="000.000.000-00 ou 00.000.000/0000-00"
                  />
                </div>
                <div className="field">
                  <label>Percentual (%)</label>
                  <NumberField kind="percent" value={h.percent} onChange={(v) => update(h.id, { percent: Math.abs(v) })} />
                </div>
              </div>

              <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginTop: 12 }}>
                <label className="checkbox-row">
                  <input
                    type="radio"
                    name={`scope-${h.id}`}
                    checked={h.scope === 'ALL'}
                    onChange={() => update(h.id, { scope: 'ALL' })}
                  />
                  <span>Todas as verbas do crédito (saldo líquido + multas)</span>
                </label>
                <label className="checkbox-row">
                  <input
                    type="radio"
                    name={`scope-${h.id}`}
                    checked={h.scope === 'SELECTED'}
                    onChange={() =>
                      update(h.id, {
                        scope: 'SELECTED',
                        // Começa com tudo marcado: o usuário desmarca o que não entra
                        parcelIds: h.parcelIds.length || h.fineIds.length ? h.parcelIds : allParcelIds,
                        fineIds: h.parcelIds.length || h.fineIds.length ? h.fineIds : allFineIds,
                      })
                    }
                  />
                  <span>Selecionar as verbas</span>
                </label>
              </div>

              {h.scope === 'SELECTED' && (
                <div style={{ marginTop: 10 }}>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => update(h.id, { parcelIds: allParcelIds, fineIds: allFineIds })}
                    >
                      Marcar todas
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => update(h.id, { parcelIds: [], fineIds: [] })}>
                      Desmarcar todas
                    </button>
                  </div>
                  <div className="table-wrap" style={{ maxHeight: 320 }}>
                    <table className="dm-table" style={{ fontSize: 12 }}>
                      <thead>
                        <tr>
                          <th style={{ width: 32 }}></th>
                          <th>Data</th>
                          <th>Verba</th>
                          <th>Categoria</th>
                          <th className="num">Valor atualizado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {parcelResults.map((pr) => (
                          <tr key={pr.parcel.id}>
                            <td>
                              <input
                                type="checkbox"
                                checked={h.parcelIds.includes(pr.parcel.id)}
                                onChange={() => update(h.id, { parcelIds: toggleId(h.parcelIds, pr.parcel.id) })}
                              />
                            </td>
                            <td>{formatDateBR(pr.parcel.date)}</td>
                            <td>{pr.parcel.description || '–'}</td>
                            <td>{CATEGORY_SHORT[pr.parcel.category] || pr.parcel.category}</td>
                            <td className="num">
                              {pr.signedSubtotal < 0 ? `− ${formatBRL(-pr.signedSubtotal)}` : formatBRL(pr.signedSubtotal)}
                            </td>
                          </tr>
                        ))}
                        {finesResults.map((fr) => (
                          <tr key={fr.fine.id}>
                            <td>
                              <input
                                type="checkbox"
                                checked={h.fineIds.includes(fr.fine.id)}
                                onChange={() => update(h.id, { fineIds: toggleId(h.fineIds, fr.fine.id) })}
                              />
                            </td>
                            <td>–</td>
                            <td>{fr.fine.name}</td>
                            <td>Multa</td>
                            <td className="num">{formatBRL(fr.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="field-hint" style={{ marginTop: 6 }}>
                    Abatimentos marcados entram negativos na base.
                  </div>
                </div>
              )}

              {res && (
                <div className="field-hint" style={{ marginTop: 10 }}>
                  {res.detail} · base {formatBRL(res.baseAmount)} · destaque {formatBRL(res.amount)}
                </div>
              )}
            </div>
          );
        })
      )}

      {highlights.some((h) => h.enabled) && (
        <div className="card-tint" style={{ display: 'flex', gap: 24, flexWrap: 'wrap', fontSize: 13 }}>
          <span>
            Crédito do exequente: <strong>{formatBRL(creditorCredit)}</strong>
          </span>
          <span>
            Destaques: <strong>− {formatBRL(creditorCredit - creditorNet)}</strong>
          </span>
          <span>
            Líquido ao exequente: <strong className="money">{formatBRL(creditorNet)}</strong>
          </span>
        </div>
      )}
    </div>
  );
};
