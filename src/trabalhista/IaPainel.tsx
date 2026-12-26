import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardCopy, ExternalLink, FileUp, Loader2, Sparkles, X } from 'lucide-react';
import { analyzePages, autoSelectPages, buildDocumentMarkdown, type PageInfo } from '../engine/aiExtraction';
import { readPdfPages } from '../engine/importers';
import { AI_PROVIDERS, callAi, getAiKey, loadAiConfig, saveAiConfig, setAiKey, type AiProviderId } from '../utils/aiProviders';
import { Campo } from './Campo';
import { aplicarLeitura, esquemaGemini, lerResposta, montarPrompt, PAGINA_TRABALHISTA, type LeituraIa } from './ia';
import { acharMunicipio, carregarMunicipios } from './municipios';
import type { CalculoTrabalhista } from './types';

interface Props {
  calc: CalculoTrabalhista;
  onAplicar: (c: CalculoTrabalhista, alertas: string[]) => void;
  onFechar: () => void;
}

export const IaPainel: React.FC<Props> = ({ calc, onAplicar, onFechar }) => {
  const [paginas, setPaginas] = useState<PageInfo[]>([]);
  const [selecionadas, setSelecionadas] = useState<Set<number>>(new Set());
  const [ocultar, setOcultar] = useState(true);
  const [modo, setModo] = useState<'CHAVE' | 'CHAT'>('CHAVE');
  const [cfg, setCfg] = useState(loadAiConfig);
  const [chave, setChave] = useState(() => getAiKey(loadAiConfig().provider));
  const [resposta, setResposta] = useState('');
  const [ocupado, setOcupado] = useState('');
  const [erro, setErro] = useState('');
  const [copiado, setCopiado] = useState(false);
  const [leitura, setLeitura] = useState<LeituraIa | null>(null);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const cancelar = useRef<AbortController | null>(null);
  const painel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    painel.current?.focus();
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && onFechar();
    window.addEventListener('keydown', tecla);
    return () => {
      window.removeEventListener('keydown', tecla);
      cancelar.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const documento = useMemo(() => buildDocumentMarkdown(paginas, selecionadas, ocultar), [paginas, selecionadas, ocultar]);
  const semTexto = paginas.length > 0 && paginas.every((p) => p.empty);
  const prompt = useMemo(() => montarPrompt(documento, semTexto), [documento, semTexto]);
  const provedor = AI_PROVIDERS[cfg.provider];

  const abrir = async (arquivos: File[]) => {
    if (!arquivos.length) return;
    setErro('');
    try {
      const lidas = [];
      for (const f of arquivos) {
        if (!/\.pdf$/i.test(f.name)) throw new Error(`"${f.name}" não é PDF.`);
        lidas.push(...(await readPdfPages(f, (d, t) => setOcupado(`Lendo ${f.name}: página ${d} de ${t}…`))));
      }
      const analisadas = analyzePages(lidas);
      const escolha = autoSelectPages(analisadas);
      for (const p of analisadas) if (!p.empty && PAGINA_TRABALHISTA.test(p.clean)) escolha.add(p.ref);
      setPaginas(analisadas);
      setSelecionadas(escolha);
      if (analisadas.every((p) => p.empty)) {
        setModo('CHAT');
        setErro('O PDF é digitalizado e não tem texto. Copie o pedido abaixo e anexe o PDF no chat de IA que você usa.');
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível ler o PDF.');
    } finally {
      setOcupado('');
    }
  };

  const conferir = (texto: string) => {
    try {
      const l = lerResposta(texto);
      setLeitura(l);
      setMarcados(new Set(l.itens.map((i) => i.chave)));
      setErro('');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Resposta não reconhecida.');
    }
  };

  const enviar = async () => {
    setErro('');
    setOcupado('A IA está lendo as peças…');
    saveAiConfig(cfg);
    setAiKey(cfg.provider, chave, cfg.rememberKey);
    cancelar.current = new AbortController();
    try {
      conferir(
        await callAi({
          provider: cfg.provider,
          model: cfg.models[cfg.provider],
          apiKey: chave.trim(),
          baseUrl: cfg.baseUrl,
          prompt,
          signal: cancelar.current.signal,
          schema: esquemaGemini(),
        })
      );
    } catch (e) {
      if (!(e instanceof Error && e.name === 'AbortError')) setErro(e instanceof Error ? e.message : 'A IA não respondeu.');
    } finally {
      setOcupado('');
    }
  };

  const aplicar = async () => {
    if (!leitura) return;
    const novo = aplicarLeitura(calc, leitura, marcados);
    const alertas = [...leitura.alertas];
    if (leitura.municipio && marcados.has('municipio')) {
      const codigo = await carregarMunicipios().then((m) => acharMunicipio(m, leitura.municipio!.nome, leitura.municipio!.uf), () => null);
      if (codigo) novo.contrato.municipio = codigo;
      else alertas.push(`Escolha o município na lista: "${leitura.municipio.nome}" não foi identificado.`);
    }
    onAplicar(novo, alertas);
  };

  const trocar = <T,>(s: Set<T>, v: T) => {
    const n = new Set(s);
    if (!n.delete(v)) n.add(v);
    return n;
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !ocupado && onFechar()}>
      <div className="modal-panel" role="dialog" aria-modal="true" aria-labelledby="ia-titulo" ref={painel} tabIndex={-1}>
        <div className="section-header">
          <div>
            <h2 id="ia-titulo" className="section-title">{leitura ? 'Confira o que a IA encontrou' : 'Preencher com IA'}</h2>
            <p className="section-subtitle">
              {leitura ? 'Desmarque o que não estiver certo. Só o que ficar marcado vai para o cálculo.' : 'Envie a sentença, o acórdão ou a petição inicial. A IA extrai os dados; as contas são feitas pela calculadora.'}
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onFechar} aria-label="Fechar"><X size={16} /></button>
        </div>

        {erro && <div className="notice-box" role="alert">{erro}</div>}

        {leitura ? (
          <>
            {leitura.alertas.length > 0 && (
              <div className="notice-box"><strong>Pontos a conferir</strong><ul className="trab-lista">{leitura.alertas.map((a, i) => <li key={i}>{a}</li>)}</ul></div>
            )}
            <ul className="trab-leitura">
              {leitura.itens.map((i) => (
                <li key={i.chave}>
                  <label>
                    <input type="checkbox" checked={marcados.has(i.chave)} onChange={() => setMarcados(trocar(marcados, i.chave))} />
                    <span>
                      <strong>{i.rotulo}:</strong> {i.valor}
                      <span className="field-hint">
                        {i.fonte.pagina ? `Página ${i.fonte.pagina}` : 'Sem página indicada'}{i.fonte.trecho && `: "${i.fonte.trecho}"`}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="trab-linha">
              <button type="button" className="btn btn-primary" disabled={!marcados.size} onClick={aplicar}>Usar no cálculo</button>
              <button type="button" className="btn btn-ghost" onClick={() => setLeitura(null)}>Voltar</button>
            </div>
          </>
        ) : (
          <>
            <div className="trab-linha">
              <label className="btn">
                <FileUp size={15} /> {paginas.length ? 'Trocar PDF' : 'Escolher PDF'}
                <input type="file" accept=".pdf,application/pdf" multiple className="trab-oculto" disabled={!!ocupado}
                  onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; abrir(f); }} />
              </label>
              {paginas.length > 0 && !semTexto && <span>{selecionadas.size} de {paginas.length} páginas serão lidas</span>}
              <label className="checkbox-row">
                <input type="checkbox" checked={ocultar} onChange={(e) => setOcultar(e.target.checked)} />
                Ocultar CPF, CNPJ, PIS, e-mail e telefone
              </label>
            </div>
            {paginas.length > 1 && !semTexto && (
              <details className="trab-mais">
                <summary>Escolher as páginas</summary>
                <div className="trab-paginas">
                  {paginas.map((p) => (
                    <label key={p.ref} className="checkbox-row">
                      <input type="checkbox" disabled={p.empty} checked={selecionadas.has(p.ref)} onChange={() => setSelecionadas(trocar(selecionadas, p.ref))} />
                      {p.ref}{p.empty ? ' (sem texto)' : ''}
                    </label>
                  ))}
                </div>
              </details>
            )}

            {paginas.length > 0 && (
              <>
                <div className="trab-linha" role="group" aria-label="Como enviar">
                  <button type="button" className={`btn btn-sm ${modo === 'CHAVE' ? 'btn-ink' : ''}`} aria-pressed={modo === 'CHAVE'} disabled={semTexto} onClick={() => setModo('CHAVE')}>Com chave de API</button>
                  <button type="button" className={`btn btn-sm ${modo === 'CHAT' ? 'btn-ink' : ''}`} aria-pressed={modo === 'CHAT'} onClick={() => setModo('CHAT')}>Pelo chat de IA que já uso</button>
                </div>
                {modo === 'CHAVE' ? (
                  <>
                    <div className="grid-3">
                      <Campo rotulo="Serviço">
                        {(id) => (
                          <select id={id} value={cfg.provider} onChange={(e) => { const provider = e.target.value as AiProviderId; setCfg({ ...cfg, provider }); setChave(getAiKey(provider)); }}>
                            {Object.values(AI_PROVIDERS).map((p) => <option key={p.id} value={p.id}>{p.short}</option>)}
                          </select>
                        )}
                      </Campo>
                      <Campo rotulo="Sua chave">
                        {(id) => <input id={id} type="password" autoComplete="off" value={chave} placeholder={provedor.keyPlaceholder} onChange={(e) => setChave(e.target.value)} />}
                      </Campo>
                      <Campo rotulo="Modelo">
                        {(id) => <input id={id} value={cfg.models[cfg.provider]} onChange={(e) => setCfg({ ...cfg, models: { ...cfg.models, [cfg.provider]: e.target.value } })} />}
                      </Campo>
                      {cfg.provider === 'openai' && (
                        <Campo rotulo="Endereço da API">{(id) => <input id={id} value={cfg.baseUrl} placeholder="https://…/v1" onChange={(e) => setCfg({ ...cfg, baseUrl: e.target.value })} />}</Campo>
                      )}
                    </div>
                    <p className="field-hint">
                      {provedor.keyUrl && <a href={provedor.keyUrl} target="_blank" rel="noopener noreferrer">Criar chave <ExternalLink size={11} /></a>}{' '}
                      A chave fica neste navegador e o texto vai direto ao serviço escolhido. {provedor.privacy.split('. ')[0]}.
                    </p>
                    <label className="checkbox-row">
                      <input type="checkbox" checked={cfg.rememberKey} onChange={(e) => setCfg({ ...cfg, rememberKey: e.target.checked })} />
                      Lembrar a chave neste navegador
                    </label>
                    <div className="trab-linha">
                      <button type="button" className="btn btn-primary" disabled={!!ocupado || !selecionadas.size} onClick={enviar}>
                        {ocupado ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />} Ler com a IA
                      </button>
                      {ocupado && <button type="button" className="btn btn-ghost" onClick={() => cancelar.current?.abort()}>Cancelar</button>}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="trab-linha">
                      <button type="button" className="btn btn-primary"
                        onClick={() => navigator.clipboard.writeText(prompt).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 2000); }, () => setErro('O navegador não deixou copiar. Selecione o texto e copie à mão.'))}>
                        <ClipboardCopy size={15} /> {copiado ? 'Copiado' : 'Copiar o pedido'}
                      </button>
                      <span className="field-hint">Cole no chat{semTexto ? ', anexe o PDF' : ''} e traga a resposta para cá.</span>
                    </div>
                    <textarea className="trab-texto" readOnly rows={4} value={prompt} aria-label="Pedido para a IA" />
                    <textarea className="trab-texto" rows={6} value={resposta} placeholder="Cole aqui a resposta da IA" aria-label="Resposta da IA" onChange={(e) => setResposta(e.target.value)} />
                    <button type="button" className="btn btn-primary" disabled={!resposta.trim()} onClick={() => conferir(resposta)}>Conferir a resposta</button>
                  </>
                )}
              </>
            )}
            {ocupado && <p role="status">{ocupado}</p>}
          </>
        )}
      </div>
    </div>
  );
};
