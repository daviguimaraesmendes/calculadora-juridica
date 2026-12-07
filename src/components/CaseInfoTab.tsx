import React, { useState } from 'react';
import { NumberField } from './NumberField';
import { Plus, Save, Trash2, UserCheck } from 'lucide-react';
import type { CaseInfo, FazendaPublicaInfo, Party, ResponsibleInfo, RraResult } from '../types/calculator';
import { maskCNJ } from '../utils/format';
import {
  EMPTY_RESPONSIBLE,
  loadResponsibleProfile,
  saveResponsibleProfile,
} from '../engine/state';
import { FazendaPublicaPanel } from './FazendaPublicaPanel';

interface Props {
  title: string;
  onTitleChange: (v: string) => void;
  caseInfo: CaseInfo;
  onChange: (next: CaseInfo) => void;
  responsible: ResponsibleInfo;
  onResponsibleChange: (next: ResponsibleInfo) => void;
  fazendaPublica: FazendaPublicaInfo;
  onFazendaPublicaChange: (next: FazendaPublicaInfo) => void;
  rra: RraResult;
}

export const CaseInfoTab: React.FC<Props> = ({
  title,
  onTitleChange,
  caseInfo,
  onChange,
  responsible,
  onResponsibleChange,
  fazendaPublica,
  onFazendaPublicaChange,
  rra,
}) => {
  const [profileMsg, setProfileMsg] = useState('');
  const hasProfile = !!loadResponsibleProfile();
  const updResp = (patch: Partial<ResponsibleInfo>) => onResponsibleChange({ ...responsible, ...patch });
  const update = <K extends keyof CaseInfo>(key: K, value: CaseInfo[K]) => {
    onChange({ ...caseInfo, [key]: value });
  };

  const addParty = (role: Party['role']) => {
    const next: Party = {
      id: `party-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: '',
      document: '',
      role,
    };
    update('parties', [...caseInfo.parties, next]);
  };

  const updateParty = (id: string, patch: Partial<Party>) => {
    update(
      'parties',
      caseInfo.parties.map((p) => (p.id === id ? { ...p, ...patch } : p))
    );
  };

  const removeParty = (id: string) => {
    update(
      'parties',
      caseInfo.parties.filter((p) => p.id !== id)
    );
  };

  return (
    <div>
      <div className="section-header">
        <div>
          <h2 className="section-title">Identificação do Processo e Marcos Temporais</h2>
          <p className="section-subtitle">
            Dados que constarão no cabeçalho do demonstrativo e balizam o termo inicial de juros e
            honorários.
          </p>
        </div>
      </div>

      <div className="card">
        <div className="card-title">Dados do Processo</div>
        <div className="grid-3">
          <div className="field">
            <label>Título do Cálculo (identificação interna)</label>
            <input
              value={title}
              onChange={(e) => onTitleChange(e.target.value)}
              placeholder="Ex.: Cumprimento de Sentença – Caso Silva"
            />
          </div>
          <div className="field">
            <label>Número do Processo (CNJ)</label>
            <input
              value={caseInfo.processNumber}
              onChange={(e) => update('processNumber', maskCNJ(e.target.value))}
              placeholder="0000000-00.0000.0.00.0000"
            />
          </div>
          <div className="field">
            <label>Data-Base da Atualização</label>
            <input
              type="date"
              value={caseInfo.baseDate}
              onChange={(e) => update('baseDate', e.target.value)}
            />
          </div>
          <div className="field">
            <label>Juízo / Vara / Tribunal</label>
            <input
              value={caseInfo.court}
              onChange={(e) => update('court', e.target.value)}
              placeholder="Ex.: 5ª Vara Cível da Comarca de Fortaleza/CE"
            />
          </div>
          <div className="field">
            <label>Fase / Natureza do Cálculo</label>
            <select value={caseInfo.phase} onChange={(e) => update('phase', e.target.value)}>
              <option value="Cumprimento de Sentença">Cumprimento de Sentença</option>
              <option value="Liquidação de Sentença">Liquidação de Sentença</option>
              <option value="Execução de Título Extrajudicial">
                Execução de Título Extrajudicial
              </option>
              <option value="Impugnação / Conferência de Cálculos">
                Impugnação / Conferência de Cálculos
              </option>
              <option value="Atualização Extrajudicial / Acordo">
                Atualização Extrajudicial / Acordo
              </option>
            </select>
          </div>
          <div className="field">
            <label>Valor da Causa (opcional – base p/ honorários)</label>
            <NumberField
              kind="money"
              blankZero
              value={caseInfo.caseValue}
              onChange={(v) => update('caseValue', Math.abs(v))}
              placeholder="0,00"
            />
          </div>
          {caseInfo.caseValue > 0 && (
            <div className="field">
              <label>Valor da causa atualizado desde</label>
              <input
                type="date"
                value={caseInfo.caseValueDate}
                onChange={(e) => update('caseValueDate', e.target.value)}
              />
              <span className="field-hint">Vazio = data do ajuizamento.</span>
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-title">Marcos Processuais (referência para juros e honorários)</div>
        <div className="grid-4">
          <div className="field">
            <label>Data do Ajuizamento</label>
            <input
              type="date"
              value={caseInfo.filingDate}
              onChange={(e) => {
                const v = e.target.value;
                onChange({
                  ...caseInfo,
                  filingDate: v,
                  caseValueDate: caseInfo.caseValueDate || v,
                });
              }}
            />
          </div>
          <div className="field">
            <label>Data da Citação</label>
            <input
              type="date"
              value={caseInfo.citationDate}
              onChange={(e) => update('citationDate', e.target.value)}
            />
            <span className="field-hint">Usada quando o regime define juros desde a citação.</span>
          </div>
          <div className="field">
            <label>Data da Sentença / Acórdão</label>
            <input
              type="date"
              value={caseInfo.judgmentDate}
              onChange={(e) => update('judgmentDate', e.target.value)}
            />
          </div>
          <div className="field">
            <label>Trânsito em Julgado</label>
            <input
              type="date"
              value={caseInfo.finalityDate}
              onChange={(e) => update('finalityDate', e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-title">
          <span>Partes (Exequentes e Executados)</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-sm" onClick={() => addParty('EXEQUENTE')}>
              <Plus size={14} /> Exequente / Credor
            </button>
            <button type="button" className="btn btn-sm" onClick={() => addParty('EXECUTADO')}>
              <Plus size={14} /> Executado / Devedor
            </button>
          </div>
        </div>

        {caseInfo.parties.length === 0 ? (
          <p className="section-subtitle">Nenhuma parte cadastrada.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {caseInfo.parties.map((party) => (
              <div
                key={party.id}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '150px 1fr 190px 38px',
                  gap: 10,
                  alignItems: 'center',
                }}
              >
                <select
                  value={party.role}
                  onChange={(e) =>
                    updateParty(party.id, { role: e.target.value as Party['role'] })
                  }
                  style={{
                    padding: '8px 10px',
                    borderRadius: 7,
                    border: '1px solid var(--dm-line)',
                    background: 'var(--dm-paper)',
                  }}
                >
                  <option value="EXEQUENTE">Exequente / Credor</option>
                  <option value="EXECUTADO">Executado / Devedor</option>
                </select>
                <input
                  value={party.name}
                  onChange={(e) => updateParty(party.id, { name: e.target.value })}
                  placeholder="Nome completo ou razão social"
                  style={{
                    padding: '8px 10px',
                    borderRadius: 7,
                    border: '1px solid var(--dm-line)',
                    background: 'var(--dm-paper)',
                  }}
                />
                <input
                  value={party.document}
                  onChange={(e) => updateParty(party.id, { document: e.target.value })}
                  placeholder="CPF / CNPJ (opcional)"
                  style={{
                    padding: '8px 10px',
                    borderRadius: 7,
                    border: '1px solid var(--dm-line)',
                    background: 'var(--dm-paper)',
                  }}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={() => removeParty(party.id)}
                  title="Remover parte"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <FazendaPublicaPanel
        idPrefix="fp-case"
        value={fazendaPublica}
        rra={rra}
        baseDate={caseInfo.baseDate}
        onChange={onFazendaPublicaChange}
      />

      <div className="card">
        <div className="card-title">
          <span>Responsável pelo Cálculo</span>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {hasProfile && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  const p = loadResponsibleProfile();
                  if (p) onResponsibleChange(p);
                }}
              >
                <UserCheck size={14} /> Usar meu perfil salvo
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                saveResponsibleProfile(responsible);
                setProfileMsg('Perfil salvo neste navegador: será preenchido nos novos cálculos.');
              }}
            >
              <Save size={14} /> Salvar como meu perfil
            </button>
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => {
                onResponsibleChange({ ...EMPTY_RESPONSIBLE });
                setProfileMsg('Dados do responsável removidos deste cálculo.');
              }}
            >
              <Trash2 size={14} /> Limpar
            </button>
          </div>
        </div>
        <p className="field-hint" style={{ marginTop: 0 }}>
          Opcional. O que aparece no PDF/Excel baixado é definido em “Opções de exportação”, na aba
          Demonstrativo: é possível baixar o cálculo sem nenhum dado do responsável.
        </p>
        <div className="grid-3">
          <div className="field">
            <label>Nome</label>
            <input value={responsible.name} onChange={(e) => updResp({ name: e.target.value })} />
          </div>
          <div className="field">
            <label>Qualificação</label>
            <input
              value={responsible.qualification}
              onChange={(e) => updResp({ qualification: e.target.value })}
              placeholder="Advogado(a), Contador(a), Perito(a) judicial..."
            />
          </div>
          <div className="field">
            <label>Registro profissional</label>
            <input
              value={responsible.registration}
              onChange={(e) => updResp({ registration: e.target.value })}
              placeholder="OAB/UF nº, CRC/UF nº..."
            />
          </div>
          <div className="field">
            <label>Escritório / Empresa / Órgão</label>
            <input value={responsible.organization} onChange={(e) => updResp({ organization: e.target.value })} />
          </div>
          <div className="field">
            <label>E-mail</label>
            <input type="email" value={responsible.email} onChange={(e) => updResp({ email: e.target.value })} />
          </div>
          <div className="field">
            <label>Telefone</label>
            <input value={responsible.phone} onChange={(e) => updResp({ phone: e.target.value })} />
          </div>
          <div className="field">
            <label>Local (para a data de assinatura)</label>
            <input value={responsible.city} onChange={(e) => updResp({ city: e.target.value })} placeholder="Cidade/UF" />
          </div>
        </div>
        {profileMsg && <div className="field-hint" style={{ marginTop: 8 }}>{profileMsg}</div>}
      </div>

      <div className="card">
        <div className="card-title">Observações Metodológicas (exibidas no Demonstrativo)</div>
        <div className="field">
          <textarea
            rows={3}
            value={caseInfo.notes}
            onChange={(e) => update('notes', e.target.value)}
            placeholder="Ex.: Cálculo elaborado em cumprimento ao v. acórdão de fls. ..., observando a transição da Lei nº 14.905/2024 a partir de 30/08/2024."
          />
        </div>
      </div>
    </div>
  );
};
