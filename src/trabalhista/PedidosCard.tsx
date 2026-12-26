import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { NumberField } from '../components/NumberField';
import { formatBRL, formatYMBR } from '../utils/format';
import { Campo, CampoData } from './Campo';
import { maior, menor, meses, ymDe } from './datas';
import { SEMANAS_NO_MES } from './ia';
import { novoPedido, TIPOS } from './padrao';
import type { Contrato, Pedido, TipoPedido } from './types';
import { dataPrescricao, fimContrato } from './verbas';

interface Props {
  contrato: Contrato;
  pedidos: Pedido[];
  fgts: boolean;
  onFgts: (v: boolean) => void;
  onChange: (p: Pedido[]) => void;
}

const POR_HORA: TipoPedido[] = ['HORAS_EXTRAS', 'INTERVALO', 'ADICIONAL_NOTURNO'];
const POR_VALOR: TipoPedido[] = ['DIFERENCA_SALARIAL', 'MENSAL', 'UNICA'];

/** Só os meses do pedido entram na conta. */
const abatido = (p: Pedido, c: Contrato) => {
  const de = (p.de || c.admissao).slice(0, 7);
  const ate = (p.ate || (c.motivo === 'ATIVO' ? '' : c.demissao) || '9999').slice(0, 7);
  return Object.fromEntries(Object.entries(p.pagoPorMes ?? {}).filter(([ym]) => ym >= de && ym <= ate));
};
const soma = (porMes: Record<string, number> = {}) => Object.values(porMes).reduce((t, v) => t + v, 0);

export const PedidosCard: React.FC<Props> = ({ contrato, pedidos, fgts, onFgts, onChange }) => {
  const importadas = pedidos.filter((p) => p.valorPorMes);
  return (
    <section className="card" aria-label="Verbas do contrato">
      <h2 className="card-title">2. Verbas do período trabalhado</h2>
      <div className="trab-chips">
        {(Object.keys(TIPOS) as TipoPedido[]).map((t) => (
          <button key={t} type="button" className="btn btn-sm" onClick={() => onChange([...pedidos, novoPedido(t)])}>
            <Plus size={13} /> {TIPOS[t].nome}
          </button>
        ))}
      </div>
      {importadas.length > 0 && (
        <div className="trab-pedido">
          <strong>Verbas do arquivo .PJC</strong>
          <p className="field-hint">Valores mensais prontos, sem novos reflexos. Remova as que não quiser cobrar.</p>
          <ul className="trab-importadas">
            {importadas.map((p) => (
              <li key={p.id}>
                <span>{p.nome}</span>
                <span className="num">{formatBRL(soma(p.valorPorMes))}</span>
                <button type="button" className="btn btn-ghost btn-sm" aria-label={`Remover ${p.nome}`} onClick={() => onChange(pedidos.filter((x) => x.id !== p.id))}>
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {pedidos.filter((p) => !p.valorPorMes).map((p) => (
        <PedidoForm
          key={p.id}
          p={p}
          contrato={contrato}
          onChange={(d) => onChange(pedidos.map((x) => (x.id === p.id ? { ...x, ...d } : x)))}
          onRemove={() => onChange(pedidos.filter((x) => x.id !== p.id))}
        />
      ))}
      <label className="checkbox-row">
        <input type="checkbox" checked={fgts} onChange={(e) => onFgts(e.target.checked)} />
        Calcular FGTS (e a multa, se couber) sobre as verbas salariais
      </label>
    </section>
  );
};

interface FormProps {
  p: Pedido;
  contrato: Contrato;
  onChange: (d: Partial<Pedido>) => void;
  onRemove: () => void;
}

const PedidoForm: React.FC<FormProps> = ({ p, contrato: c, onChange, onRemove }) => {
  const [semanal, setSemanal] = useState(false);
  const porHora = POR_HORA.includes(p.tipo);
  const comReflexo = !['INTERVALO', 'FGTS_NAO_DEPOSITADO', 'UNICA'].includes(p.tipo);
  const fator = semanal ? SEMANAS_NO_MES : 1;
  return (
    <div className="trab-pedido">
      <div className="trab-pedido-topo">
        <input className="trab-nome" aria-label="Nome da verba" value={p.nome} maxLength={80} onChange={(e) => onChange({ nome: e.target.value })} />
        <button type="button" className="btn btn-ghost btn-sm" onClick={onRemove} aria-label={`Remover ${p.nome}`}>
          <Trash2 size={14} />
        </button>
      </div>
      <p className="field-hint">{TIPOS[p.tipo].ajuda}</p>
      <div className="grid-4">
        {porHora && (
          <Campo rotulo="Horas" dica={semanal && p.horas ? `${p.horas.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} por mês` : undefined}>
            {(id) => (
              <div className="trab-salario">
                <NumberField id={id} kind="percent" blankZero placeholder="0" value={Math.round((p.horas / fator) * 1e4) / 1e4}
                  onChange={(v) => onChange({ horas: v * fator })} />
                <select aria-label="Unidade das horas" value={semanal ? 'S' : 'M'} onChange={(e) => setSemanal(e.target.value === 'S')}>
                  <option value="M">por mês</option>
                  <option value="S">por semana</option>
                </select>
              </div>
            )}
          </Campo>
        )}
        {(porHora || p.tipo === 'INSALUBRIDADE' || p.tipo === 'PERICULOSIDADE') && (
          <Campo rotulo={p.tipo === 'INSALUBRIDADE' ? 'Grau (%)' : 'Adicional (%)'}>
            {(id) =>
              p.tipo === 'INSALUBRIDADE' ? (
                <select id={id} value={p.percentual} onChange={(e) => onChange({ percentual: Number(e.target.value) })}>
                  {[...new Set([10, 20, 40, p.percentual])].map((v) => <option key={v} value={v}>{v}%</option>)}
                </select>
              ) : (
                <NumberField id={id} kind="percent" value={p.percentual} onChange={(percentual) => onChange({ percentual })} />
              )
            }
          </Campo>
        )}
        {p.tipo === 'INSALUBRIDADE' && (
          <Campo rotulo="Base mensal (R$)" dica="Em branco: salário mínimo de cada mês">
            {(id) => <NumberField id={id} blankZero placeholder="salário mínimo" value={p.base} onChange={(base) => onChange({ base })} />}
          </Campo>
        )}
        {POR_VALOR.includes(p.tipo) && (
          <Campo rotulo={p.tipo === 'UNICA' ? 'Valor (R$)' : 'Valor por mês (R$)'}>
            {(id) => <NumberField id={id} blankZero placeholder="0,00" value={p.valor} onChange={(valor) => onChange({ valor })} />}
          </Campo>
        )}
        <Campo rotulo={p.tipo === 'UNICA' ? 'Vencimento' : 'De'} dica={p.tipo === 'UNICA' ? undefined : 'Em branco: admissão'}>
          {(id) => <CampoData id={id} valor={p.de} onChange={(de) => onChange({ de })} />}
        </Campo>
        {p.tipo !== 'UNICA' && (
          <Campo rotulo="Até" dica="Em branco: fim do contrato">{(id) => <CampoData id={id} valor={p.ate} onChange={(ate) => onChange({ ate })} />}</Campo>
        )}
      </div>
      <div className="trab-linha">
        {comReflexo && (
          <label className="checkbox-row">
            <input type="checkbox" checked={p.reflexos} onChange={(e) => onChange({ reflexos: e.target.checked })} />
            Reflexos em 13º, férias + 1/3 e aviso
          </label>
        )}
        {comReflexo && (
          <label className="checkbox-row">
            <input type="checkbox" checked={p.dsr} disabled={!p.reflexos} onChange={(e) => onChange({ dsr: e.target.checked })} />
            Reflexo no repouso semanal
          </label>
        )}
        {['INSALUBRIDADE', 'PERICULOSIDADE', 'DIFERENCA_SALARIAL'].includes(p.tipo) && (
          <label className="checkbox-row">
            <input type="checkbox" checked={p.integraHora} onChange={(e) => onChange({ integraHora: e.target.checked })} />
            Entra na base das horas pedidas
          </label>
        )}
        {(p.tipo === 'UNICA' || p.tipo === 'MENSAL') && (
          <label className="checkbox-row">
            <input type="checkbox" checked={p.salarial} onChange={(e) => onChange({ salarial: e.target.checked })} />
            Natureza salarial
          </label>
        )}
      </div>
      {p.pagoPorMes && (
        <p className="field-hint">
          Abatidos {formatBRL(soma(abatido(p, c)))} já pagos, lidos do contracheque.{' '}
          {soma(p.pagoPorMes) - soma(abatido(p, c)) > 0.005 && 'Os meses fora do período do pedido não entram. '}
          <button type="button" className="trab-abrir" onClick={() => onChange({ pagoPorMes: undefined })}>Não abater</button>
        </p>
      )}
      {porHora && <HorasPorMes p={p} c={c} onChange={onChange} />}
    </div>
  );
};

const HorasPorMes: React.FC<{ p: Pedido; c: Contrato; onChange: (d: Partial<Pedido>) => void }> = ({ p, c, onChange }) => {
  const [aberto, setAberto] = useState(false);
  const fim = menor(p.ate || fimContrato(c), fimContrato(c));
  const de = maior(p.de || c.admissao, dataPrescricao(c));
  if (!de || !fim || de > fim || !c.admissao) return null;
  const n = Object.keys(p.horasPorMes).length;
  return (
    <details className="trab-mais" onToggle={(e) => setAberto(e.currentTarget.open)}>
      <summary>Ajustar mês a mês{n > 0 ? ` (${n} ${n === 1 ? 'mês ajustado' : 'meses ajustados'})` : ''}</summary>
      {aberto && (
        <div className="trab-meses">
          {meses(ymDe(de), ymDe(fim)).map((ym) => (
            <label key={ym}>
              {formatYMBR(ym)}
              <input
                inputMode="decimal"
                placeholder={p.horas.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}
                defaultValue={p.horasPorMes[ym]?.toLocaleString('pt-BR') ?? ''}
                onBlur={(e) => {
                  const t = e.target.value.trim().replace(',', '.');
                  const horasPorMes = { ...p.horasPorMes };
                  if (t && Number(t) >= 0) horasPorMes[ym] = Number(t);
                  else {
                    delete horasPorMes[ym];
                    e.target.value = '';
                  }
                  onChange({ horasPorMes });
                }}
              />
            </label>
          ))}
        </div>
      )}
    </details>
  );
};
