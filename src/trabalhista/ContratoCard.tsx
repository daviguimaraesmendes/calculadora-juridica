import React, { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { NumberField } from '../components/NumberField';
import { maskCNJ } from '../utils/format';
import { Campo, CampoData } from './Campo';
import { MOTIVOS } from './ia';
import { carregarMunicipios, ufDo, type Municipios } from './municipios';
import { processoValido } from './pjc';
import type { Contrato, FaixaSalarial, Motivo } from './types';
import { dataPrescricao, INICIO_EC141 } from './verbas';

interface Props {
  contrato: Contrato;
  onChange: (dados: Partial<Contrato>) => void;
}

export const ContratoCard: React.FC<Props> = ({ contrato: c, onChange }) => {
  const [municipios, setMunicipios] = useState<Municipios | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [uf, setUf] = useState('');
  const [partes, setPartes] = useState(true);
  useEffect(() => {
    carregarMunicipios().then(setMunicipios, () => setFalhou(true));
  }, []);
  useEffect(() => {
    if (municipios && c.municipio !== null) setUf(ufDo(municipios, c.municipio));
  }, [municipios, c.municipio]);

  const salario = (i: number, dados: Partial<FaixaSalarial>) =>
    onChange({ salarios: c.salarios.map((s, k) => (k === i ? { ...s, ...dados } : s)) });
  const ativo = c.motivo === 'ATIVO';
  const comAviso = ['SEM_JUSTA_CAUSA', 'RESCISAO_INDIRETA', 'ACORDO'].includes(c.motivo);

  return (
    <section className="card" aria-label="Contrato">
      <h2 className="card-title">1. Contrato</h2>
      <div className="grid-4">
        <Campo rotulo="Admissão">{(id) => <CampoData id={id} valor={c.admissao} onChange={(admissao) => onChange({ admissao })} />}</Campo>
        <Campo rotulo="Forma de saída">
          {(id) => (
            <select id={id} value={c.motivo} onChange={(e) => onChange({ motivo: e.target.value as Motivo })}>
              {Object.entries(MOTIVOS).map(([v, r]) => (
                <option key={v} value={v}>{r}</option>
              ))}
            </select>
          )}
        </Campo>
        {!ativo && (
          <Campo rotulo="Último dia" ajuda="Último dia de contrato, sem somar o aviso indenizado. A projeção do aviso é feita aqui.">
            {(id) => <CampoData id={id} valor={c.demissao} onChange={(demissao) => onChange({ demissao })} />}
          </Campo>
        )}
        <Campo rotulo="Ajuizamento" ajuda="Separa a fase pré-judicial (IPCA-E e TRD) da fase judicial (SELIC) e conta a prescrição.">
          {(id) => <CampoData id={id} valor={c.ajuizamento} onChange={(ajuizamento) => onChange({ ajuizamento })} />}
        </Campo>
        <Campo rotulo="Atualizar até">{(id) => <CampoData id={id} valor={c.liquidacao} onChange={(liquidacao) => onChange({ liquidacao })} />}</Campo>
        {c.salarios.map((s, i) => (
          <Campo key={i} rotulo={i === 0 ? 'Salário' : `Salário ${i + 1}`}>
            {(id) => (
              <div className="trab-salario">
                <NumberField id={id} value={s.valor} blankZero placeholder="0,00" onChange={(valor) => salario(i, { valor })} />
                {i > 0 && (
                  <>
                    <input
                      type="month"
                      aria-label={`Salário ${i + 1} vale a partir de`}
                      value={s.desde}
                      onChange={(e) => salario(i, { desde: e.target.value })}
                    />
                    <button type="button" className="btn btn-ghost btn-sm" aria-label={`Remover salário ${i + 1}`}
                      onClick={() => onChange({ salarios: c.salarios.filter((_, k) => k !== i) })}>
                      <X size={14} />
                    </button>
                  </>
                )}
              </div>
            )}
          </Campo>
        ))}
      </div>
      <div className="trab-linha">
        <button type="button" className="btn btn-sm" onClick={() => onChange({ salarios: [...c.salarios, { desde: '', valor: 0 }] })}>
          <Plus size={14} /> Mudança de salário
        </button>
        {comAviso && (
          <label className="checkbox-row">
            <input type="checkbox" checked={c.avisoIndenizado} onChange={(e) => onChange({ avisoIndenizado: e.target.checked })} />
            Aviso prévio indenizado
          </label>
        )}
      </div>

      <details className="trab-mais" open={partes} onToggle={(e) => setPartes(e.currentTarget.open)}>
        <summary>Partes, município e processo (para o PJe-Calc)</summary>
        <div className="grid-4">
          <Campo rotulo="Reclamante">{(id) => <input id={id} value={c.reclamante} maxLength={120} onChange={(e) => onChange({ reclamante: e.target.value })} />}</Campo>
          <Campo rotulo="Reclamada">{(id) => <input id={id} value={c.reclamada} maxLength={120} onChange={(e) => onChange({ reclamada: e.target.value })} />}</Campo>
          <Campo rotulo="Processo" dica={processoValido(c.processo) ? 'Opcional' : 'Confira: o dígito não bate ou não é da Justiça do Trabalho.'}>
            {(id) => (
              <input id={id} value={c.processo} inputMode="numeric" placeholder="0000000-00.0000.5.00.0000" aria-invalid={!processoValido(c.processo)}
                onChange={(e) => onChange({ processo: maskCNJ(e.target.value) })} />
            )}
          </Campo>
          <Campo rotulo="Município da prestação de serviços" ajuda="O PJe-Calc exige o município para importar o arquivo."
            dica={falhou ? 'A lista de municípios não carregou. Recarregue a página para exportar em .PJC.' : undefined}>
            {(id) => (
              <div className="trab-municipio">
                <select aria-label="Estado" value={uf} disabled={!municipios}
                  onChange={(e) => {
                    setUf(e.target.value);
                    onChange({ municipio: null });
                  }}>
                  <option value="">UF</option>
                  {Object.keys(municipios ?? {}).sort().map((u) => <option key={u}>{u}</option>)}
                </select>
                <select id={id} value={c.municipio ?? ''} disabled={!uf}
                  onChange={(e) => onChange({ municipio: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">Escolha</option>
                  {(municipios?.[uf] ?? []).map(([codigo, nome]) => <option key={codigo} value={codigo}>{nome}</option>)}
                </select>
              </div>
            )}
          </Campo>
        </div>
      </details>

      <details className="trab-mais">
        <summary>Ajustes: divisor, variáveis e prescrição</summary>
        <div className="grid-4">
          <Campo rotulo="Divisor de horas" ajuda="220 na jornada de 44 horas semanais; 210 na de 42; 200 na de 40; 180 na de 36. Informe o que valia no contrato: a mudança da EC nº 141/2026 é feita pela página.">
            {(id) => <NumberField id={id} kind="integer" value={c.divisor} onChange={(divisor) => onChange({ divisor })} />}
          </Campo>
          <Campo rotulo="Média de variáveis (R$)" ajuda="Comissões e outras parcelas já pagas que entram na base das verbas rescisórias. Não inclua as verbas pedidas aqui: os reflexos delas são apurados à parte.">
            {(id) => <NumberField id={id} value={c.mediaVariavel} blankZero placeholder="0,00" onChange={(mediaVariavel) => onChange({ mediaVariavel })} />}
          </Campo>
          <Campo rotulo="Prescrição desde" ajuda="Por padrão, cinco anos antes do ajuizamento. Informe outra data se houver suspensão ou interrupção, como protesto judicial ou a Lei nº 14.010/2020."
            dica={c.prescricaoInformada ? 'Data informada por você' : 'Automática'}>
            {(id) => (
              <CampoData id={id} valor={dataPrescricao({ ...c, aplicarPrescricao: true })}
                onChange={(prescricaoInformada) => onChange({ prescricaoInformada, aplicarPrescricao: true })} />
            )}
          </Campo>
          <label className="checkbox-row trab-check">
            <input type="checkbox" checked={c.aplicarPrescricao} onChange={(e) => onChange({ aplicarPrescricao: e.target.checked })} />
            Aplicar a prescrição de cinco anos
          </label>
          {(c.motivo === 'ATIVO' ? c.liquidacao : c.demissao) >= INICIO_EC141 && (
            <div className="trab-ec141">
              <label className="checkbox-row">
                <input type="checkbox" checked={c.ec141} onChange={(e) => onChange({ ec141: e.target.checked })} />
                Aplicar a EC nº 141/2026
              </label>
              <span className="field-hint">
                Divisor 210 desde 16/12/2026 e 200 desde 16/12/2027, se o informado for maior, e dois repousos. Desmarque se a mudança
                ainda não alcança o contrato, como em contrato público sem aditamento (art. 9º).
              </span>
            </div>
          )}
        </div>
      </details>
    </section>
  );
};
