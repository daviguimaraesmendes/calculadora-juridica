import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileUp, X } from 'lucide-react';
import { formatBRL, formatDateBR, formatYMBR } from '../utils/format';
import { lerContracheque, type Contracheque } from './contracheque';
import { aplicarContracheques, aplicarPonto, faixasSalariais, mediaMensal, pagasPorMes, temHorasExtras, VERBAS_DO_PONTO } from './documentos';
import { lerDocumento, type Documento } from './lerDocumento';
import { apurarPonto, CRITERIOS_PADRAO, formatarMarca, formatarMinutos, lerAfd, lerLinhas, mesesAlternados, pareceAfd, type Celula, type CriteriosPonto, type Trabalhador } from './ponto';
import type { CalculoTrabalhista } from './types';

interface Props {
  calc: CalculoTrabalhista;
  onAplicar: (c: CalculoTrabalhista) => void;
  onFechar: () => void;
}

type Aba = 'PONTO' | 'CONTRACHEQUE';

const JORNADAS: Record<string, [string, number, number]> = {
  '8-44': ['8 horas por dia e 44 por semana', 480, 2640],
  '720-44': ['7h20 de segunda a sábado', 440, 2640],
  '848-44': ['8h48 de segunda a sexta', 528, 2640],
  '8-40': ['8 horas por dia e 40 por semana', 480, 2400],
  '6-36': ['6 horas por dia e 36 por semana', 360, 2160],
  '6-30': ['6 horas por dia e 30 por semana', 360, 1800],
  '12x36': ['Escala 12x36', 720, 0],
};

/** Cartão de ponto e contracheque lidos no navegador, por regras fixas e sem IA. */
export const DocumentosPainel: React.FC<Props> = ({ calc, onAplicar, onFechar }) => {
  const [aba, setAba] = useState<Aba>('PONTO');
  const painel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    painel.current?.focus();
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && onFechar();
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onFechar()}>
      <div className="modal-panel" role="dialog" aria-modal="true" aria-labelledby="doc-titulo" ref={painel} tabIndex={-1}>
        <div className="section-header">
          <div>
            <h2 id="doc-titulo" className="section-title">Ler ponto ou contracheque</h2>
            <p className="section-subtitle">O arquivo é lido neste navegador, sem IA, e não é enviado a nenhum servidor.</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onFechar} aria-label="Fechar"><X size={16} /></button>
        </div>
        <div className="trab-linha" role="group" aria-label="Tipo de documento">
          {(['PONTO', 'CONTRACHEQUE'] as const).map((a) => (
            <button key={a} type="button" className={`btn btn-sm ${aba === a ? 'btn-ink' : ''}`} aria-pressed={aba === a} onClick={() => setAba(a)}>
              {a === 'PONTO' ? 'Cartão de ponto' : 'Contracheque'}
            </button>
          ))}
        </div>
        {aba === 'PONTO' ? <Ponto calc={calc} onAplicar={onAplicar} /> : <Contracheques calc={calc} onAplicar={onAplicar} />}
      </div>
    </div>
  );
};

const Escolher: React.FC<{ aceita: string; formatos: string; onLidos: (d: Documento[]) => void }> = ({ aceita, formatos, onLidos }) => {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const abrir = async (arquivos: File[]) => {
    if (!arquivos.length) return;
    setErro('');
    setOcupado(true);
    try {
      onLidos(await Promise.all(arquivos.map(lerDocumento)));
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível ler o arquivo.');
    } finally {
      setOcupado(false);
    }
  };
  return (
    <>
      <label className="trab-soltar" onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          abrir([...e.dataTransfer.files]);
        }}>
        <FileUp size={20} />
        <strong>{ocupado ? 'Lendo…' : 'Escolher arquivos ou soltar aqui'}</strong>
        <span className="field-hint">{formatos}</span>
        <input type="file" multiple accept={aceita} disabled={ocupado}
          onChange={(e) => {
            const f = [...(e.target.files ?? [])];
            e.target.value = '';
            abrir(f);
          }} />
      </label>
      {erro && <div className="notice-box trab-erro" role="alert">{erro}</div>}
    </>
  );
};

const Marcar: React.FC<{ valor: boolean; onChange: (v: boolean) => void; children: React.ReactNode }> = ({ valor, onChange, children }) => (
  <label className="checkbox-row"><input type="checkbox" checked={valor} onChange={(e) => onChange(e.target.checked)} /> {children}</label>
);

const Ponto: React.FC<Pick<Props, 'calc' | 'onAplicar'>> = ({ calc, onAplicar }) => {
  const [linhas, setLinhas] = useState<Celula[][] | null>(null);
  const [pessoas, setPessoas] = useState<Trabalhador[]>([]);
  const [pessoa, setPessoa] = useState('');
  const [colado, setColado] = useState('');
  const [erro, setErro] = useState('');
  const [maximo, setMaximo] = useState(0);
  const [jornada, setJornada] = useState('8-44');
  const [criterios, setCriterios] = useState<CriteriosPonto>({ ...CRITERIOS_PADRAO, ec141: calc.contrato.ec141 });
  const [ids, setIds] = useState(() => new Set(VERBAS_DO_PONTO.map((v) => v.id)));
  const [usarMedia, setUsarMedia] = useState(false);
  const mudar = (d: Partial<CriteriosPonto>) => setCriterios((c) => ({ ...c, ...d }));

  const receberLinhas = (l: Celula[][]) => {
    const achou = lerLinhas(l).dias.length > 0;
    setErro(achou ? '' : 'Não encontrei linhas com data e horários. Confira se é o cartão de ponto ou cole as marcações.');
    setPessoas([]);
    setLinhas(achou ? l : null);
  };
  const receber = (docs: Documento[]) => {
    const afd = docs.map((d) => d.texto).filter(pareceAfd);
    if (!afd.length) return receberLinhas(docs.flatMap((d) => d.paginas.flat()));
    const lidos = lerAfd(afd.join('\n'));
    setErro('');
    setLinhas(null);
    setPessoas(lidos);
    setPessoa(lidos.length === 1 ? lidos[0].id : '');
  };

  const leitura = useMemo(() => (linhas ? lerLinhas(linhas, maximo) : null), [linhas, maximo]);
  const r = useMemo(() => {
    const dias = leitura?.dias ?? pessoas.find((p) => p.id === pessoa)?.dias ?? [];
    const [, diaria, semanal] = JORNADAS[jornada];
    return apurarPonto(dias, { ...criterios, diaria, semanal });
  }, [leitura, pessoas, pessoa, criterios, jornada]);
  const alternados = jornada === '12x36' ? [] : mesesAlternados(r.dias);
  const { admissao, demissao } = calc.contrato;
  const fora = r.meses.filter((m) => (admissao && m.ym < admissao.slice(0, 7)) || (demissao && m.ym > demissao.slice(0, 7)));
  const verbas = VERBAS_DO_PONTO.filter((v) => r.total[v.campo] > 0);

  return (
    <>
      <Escolher aceita=".pdf,.xlsx,.xlsm,.xls,.ods,.csv,.tsv,.txt,.afd" formatos="PDF com texto, planilha ou AFD do relógio. Pode enviar vários meses" onLidos={receber} />
      {erro && <div className="notice-box trab-erro" role="alert">{erro}</div>}
      <details className="trab-mais">
        <summary>Colar ou digitar as marcações</summary>
        <textarea className="trab-marcacoes" rows={5} aria-label="Marcações, uma linha por dia" value={colado} onChange={(e) => setColado(e.target.value)}
          placeholder={'04/03/2024 08:00 12:00 13:00 18:30\n05/03/2024 08:00 12:00 13:00 17:00'} />
        <button type="button" className="btn btn-sm" disabled={!colado.trim()} onClick={() => receberLinhas(colado.split('\n').map((l) => [l]))}>Ler as marcações</button>
      </details>
      {pessoas.length > 1 && (
        <label className="trab-criterio">
          De quem é o cálculo?
          <select value={pessoa} onChange={(e) => setPessoa(e.target.value)}>
            <option value="">Escolha a pessoa</option>
            {pessoas.map((p) => <option key={p.id} value={p.id}>{p.nome ? `${p.nome} (${p.id})` : p.id}</option>)}
          </select>
        </label>
      )}
      {r.meses.length > 0 && (
        <>
          <label className="trab-criterio">
            Jornada do contrato
            <select value={jornada} onChange={(e) => setJornada(e.target.value)}>
              {Object.entries(JORNADAS).map(([k, [nome]]) => <option key={k} value={k}>{nome}</option>)}
            </select>
          </label>
          <details className="trab-mais">
            <summary>Ajustar os critérios</summary>
            <label className="trab-criterio">
              Dia só com entrada e saída
              <select value={criterios.semMarcaDeIntervalo} onChange={(e) => mudar({ semMarcaDeIntervalo: e.target.value as CriteriosPonto['semMarcaDeIntervalo'] })}>
                <option value="descontar">Descontar o intervalo mínimo</option>
                <option value="nao_houve">Não houve intervalo</option>
              </select>
            </label>
            <label className="trab-criterio">
              Último dia do período de apuração
              <input type="number" min={1} max={31} value={criterios.fechamento} onChange={(e) => mudar({ fechamento: Math.min(31, Math.max(1, +e.target.value || 31)) })} />
            </label>
            {linhas && (
              <label className="trab-criterio">
                Marcações por dia
                <select value={maximo} onChange={(e) => setMaximo(+e.target.value)}>
                  {[0, 2, 4, 6, 8].map((n) => <option key={n} value={n}>{n ? `Só as ${n} primeiras` : 'Automático'}</option>)}
                </select>
              </label>
            )}
            <Marcar valor={criterios.repouso100} onChange={(repouso100) => mudar({ repouso100 })}>Domingos e feriados nacionais a 100%, sem folga em troca</Marcar>
            <Marcar valor={criterios.tolerancia} onChange={(tolerancia) => mudar({ tolerancia })}>Ignorar variação de até 10 minutos por dia (art. 58, § 1º, da CLT)</Marcar>
            <Marcar valor={criterios.horaReduzida} onChange={(horaReduzida) => mudar({ horaReduzida })}>Hora noturna de 52min30s</Marcar>
            <Marcar valor={criterios.prorrogacao} onChange={(prorrogacao) => mudar({ prorrogacao })}>Adicional noturno também depois das 5h (Súmula 60, II, do TST)</Marcar>
          </details>
          <div className="table-wrap trab-tabela">
            <table className="dm-table">
              <thead><tr><th>Verba</th><th className="num">Total</th><th className="num">Média por mês</th></tr></thead>
              <tbody>
                {verbas.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <Marcar valor={ids.has(v.id)} onChange={(sim) => setIds((s) => new Set(sim ? [...s, v.id] : [...s].filter((x) => x !== v.id)))}>{v.nome}</Marcar>
                    </td>
                    <td className="num">{formatarMinutos(r.total[v.campo])}</td>
                    <td className="num">{mediaMensal(r.meses, v.campo).toLocaleString('pt-BR')} h</td>
                  </tr>
                ))}
                {!verbas.length && <tr><td colSpan={3}>Nenhuma hora extra, noturna ou intervalo a apurar com esta jornada.</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="field-hint">
            {r.meses.length} {r.meses.length === 1 ? 'mês lido' : 'meses lidos'}, de {formatYMBR(r.meses[0].ym)} a {formatYMBR(r.meses[r.meses.length - 1].ym)}. Feriados estaduais e municipais não são reconhecidos.
          </p>
          {alternados.length > 0 && (
            <div className="notice-box">
              {alternados.length === 1 ? 'Um mês tem' : `${alternados.length} meses têm`} trabalho dia sim, dia não, como na escala 12x36 (de {formatYMBR(alternados[0])} a {formatYMBR(alternados[alternados.length - 1])}). Se for o caso, mude a jornada do contrato acima.
            </div>
          )}
          {r.incompletos > 0 && <div className="notice-box">{r.incompletos} {r.incompletos === 1 ? 'dia ficou' : 'dias ficaram'} fora da conta por falta de marcação.</div>}
          {(leitura?.ignoradas.length ?? 0) > 0 && <div className="notice-box">{leitura!.ignoradas.length} linha(s) com horários sem data reconhecida. Exemplo: "{leitura!.ignoradas[0]}".</div>}
          {fora.length > 0 && <div className="notice-box">Há cartões fora das datas do contrato ({fora.map((m) => formatYMBR(m.ym)).join(', ')}). Esses meses não entram.</div>}
          <details className="trab-mais">
            <summary>Conferir dia a dia</summary>
            <div className="table-wrap trab-dias">
              <table className="dm-table">
                <thead><tr><th>Dia</th><th>Marcações</th><th className="num">Trabalhado</th><th className="num">Extras</th></tr></thead>
                <tbody>
                  {r.dias.map((d, i) => (
                    <tr key={i}>
                      <td>{formatDateBR(d.data)}</td>
                      <td>{d.marcas.map(formatarMarca).join(' ')}</td>
                      <td className="num">{d.incompleto ? 'incompleto' : formatarMinutos(d.trabalhado)}</td>
                      <td className="num">{formatarMinutos(d.extras + d.extras100)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <div className="trab-linha">
            <button type="button" className="btn btn-primary" disabled={!verbas.some((v) => ids.has(v.id))} onClick={() => onAplicar(aplicarPonto(calc, r.meses, ids, usarMedia))}>Usar no cálculo</button>
            <Marcar valor={usarMedia} onChange={setUsarMedia}>Aplicar a média aos meses sem cartão</Marcar>
          </div>
        </>
      )}
    </>
  );
};

const Contracheques: React.FC<Pick<Props, 'calc' | 'onAplicar'>> = ({ calc, onAplicar }) => {
  const [lidos, setLidos] = useState<Contracheque[]>([]);
  const [erro, setErro] = useState('');
  // Salários já informados só mudam se a pessoa marcar.
  const [salarios, setSalarios] = useState(() => !calc.contrato.salarios.some((s) => s.valor > 0));
  const [abater, setAbater] = useState(true);
  const receber = (docs: Documento[]) => {
    const novos = docs.flatMap((d) => d.paginas.map(lerContracheque)).filter((c): c is Contracheque => !!c);
    setErro(novos.length ? '' : 'Não encontrei rubricas com valores. Confira se o arquivo é o contracheque.');
    setLidos(novos.sort((a, b) => a.competencia.localeCompare(b.competencia)));
  };
  const faixas = faixasSalariais(lidos);
  const pagas = pagasPorMes(lidos);
  const totalPago = Object.values(pagas).reduce((t, v) => t + v, 0);
  const comPedido = temHorasExtras(calc);
  const semMes = lidos.filter((c) => !c.competencia).length;

  return (
    <>
      <Escolher aceita=".pdf,.xlsx,.xls,.ods,.csv" formatos="PDF com texto ou planilha. Pode enviar todos os meses de uma vez" onLidos={receber} />
      {erro && <div className="notice-box trab-erro" role="alert">{erro}</div>}
      {lidos.length > 0 && (
        <>
          <div className="table-wrap trab-dias">
            <table className="dm-table">
              <thead><tr><th>Mês</th><th className="num">Salário-base</th><th className="num">Horas extras pagas</th><th>Soma</th></tr></thead>
              <tbody>
                {lidos.map((c, i) => (
                  <tr key={i}>
                    <td>{c.competencia ? formatYMBR(c.competencia) : 'Não identificado'}</td>
                    <td className="num">{c.salarioBase ? formatBRL(c.salarioBase) : 'não lido'}</td>
                    <td className="num">{formatBRL(pagasPorMes([c])[c.competencia] ?? 0)}</td>
                    <td>{c.confere ? 'Confere com os totais' : 'Conferir no documento'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {semMes > 0 && <div className="notice-box">{semMes} contracheque(s) sem mês identificado ficam fora.</div>}
          <div className="trab-linha">
            {faixas.length > 0 && (
              <Marcar valor={salarios} onChange={setSalarios}>
                Preencher os salários: {faixas.length === 1 ? formatBRL(faixas[0].valor) : `${faixas.length} faixas, de ${formatBRL(faixas[0].valor)} a ${formatBRL(faixas[faixas.length - 1].valor)}`}
              </Marcar>
            )}
            {totalPago > 0 && comPedido && (
              <Marcar valor={abater} onChange={setAbater}>Abater {formatBRL(totalPago)} de horas extras já pagas</Marcar>
            )}
          </div>
          {totalPago > 0 && !comPedido && <p className="field-hint">Há {formatBRL(totalPago)} de horas extras pagas. Para abater, lance antes a verba de horas extras.</p>}
          <button type="button" className="btn btn-primary" disabled={!((salarios && faixas.length) || (abater && totalPago > 0 && comPedido))}
            onClick={() => onAplicar(aplicarContracheques(calc, lidos, salarios, abater && totalPago > 0))}>
            Usar no cálculo
          </button>
        </>
      )}
    </>
  );
};
