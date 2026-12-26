import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Download, FileSpreadsheet, FileText, FolderOpen, Printer, RotateCcw, Sparkles } from 'lucide-react';
import { formatBRL, formatDateBR, todayISO } from '../utils/format';
import type { Series } from './atualizacao';
import { ContratoCard } from './ContratoCard';
import { DocumentosPainel } from './DocumentosPainel';
import { carregar, gravar, lerCopia } from './estado';
import { baixar, exportarExcel } from './exportar';
import { IaPainel } from './IaPainel';
import { calculoExemplo, calculoVazio } from './padrao';
import { PedidosCard } from './PedidosCard';
import { gerarPjc } from './pjc';
import { lerPjc } from './pjcLeitura';
import { guardarParaCreditos, retirarParaTrabalhista } from './pjcPassagem';
import { RescisaoCard } from './RescisaoCard';
import { calcular } from './resultado';
import { ResultadoCard } from './ResultadoCard';
import type { CalculoTrabalhista } from './types';

const intocado = (c: CalculoTrabalhista) => !c.contrato.admissao && !c.pedidos.length && !c.rescisorias.ativo;

export const TrabalhistaApp: React.FC = () => {
  const [calc, setCalc] = useState<CalculoTrabalhista>(carregar);
  const [series, setSeries] = useState<Series | null>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState<string[]>([]);
  const [origemAviso, setOrigemAviso] = useState('');
  const [documentos, setDocumentos] = useState(false);
  const [exportado, setExportado] = useState(false);
  const [ia, setIa] = useState(false);
  const [imprimindo, setImprimindo] = useState(false);
  const arquivo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch('../data/indices.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => setSeries(j.series))
      .catch(() => setErro('Os índices não carregaram. Verifique a conexão e recarregue a página.'));
  }, []);
  useEffect(() => gravar(calc), [calc]);
  useEffect(() => {
    const antes = () => flushSync(() => setImprimindo(true));
    const depois = () => setImprimindo(false);
    window.addEventListener('beforeprint', antes);
    window.addEventListener('afterprint', depois);
    return () => {
      window.removeEventListener('beforeprint', antes);
      window.removeEventListener('afterprint', depois);
    };
  }, []);

  const adiado = useDeferredValue(calc);
  const r = useMemo(() => (series ? calcular(adiado, series) : null), [adiado, series]);
  const pronto = !!r && r.erros.length === 0 && r.verbas.length > 0;

  const mudar = (d: Partial<CalculoTrabalhista>) => {
    setExportado(false);
    setCalc((c) => ({ ...c, ...d }));
  };
  const trocar = (novo: CalculoTrabalhista, avisos: string[] = [], origem = '') => {
    setCalc(novo);
    setAviso(avisos);
    setOrigemAviso(origem);
    setErro('');
    setExportado(false);
  };
  const podeTrocar = () => intocado(calc) || window.confirm('O cálculo que está na tela será substituído. Continuar?');

  // .PJC escolhido na tela de entrada
  useEffect(() => {
    const aberto = retirarParaTrabalhista(sessionStorage);
    if (aberto && podeTrocar()) trocar(aberto.calc, aberto.avisos, `Confira o que veio de "${aberto.nome}"`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const abrirCreditos = () => {
    try {
      guardarParaCreditos(sessionStorage, calc);
      window.location.assign('../');
    } catch {
      setErro('O navegador não permitiu levar o cálculo. Na atualização de créditos, use a importação de arquivo na aba das parcelas.');
    }
  };

  const exportarPjc = () => {
    if (!r) return;
    setErro('');
    try {
      const { nome, dados } = gerarPjc(calc, r.verbas, todayISO());
      baixar(nome, dados, 'application/octet-stream');
      setExportado(true);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível gerar o arquivo.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <div className="app-shell trab">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-block">
            <a className="brand-tag trab-home" href="../">Calculadora Jurídica</a>
            <h1 className="brand-title">Cálculo trabalhista com exportação para o PJe-Calc</h1>
          </div>
          <div className="topbar-actions no-print">
            <button type="button" className="btn btn-primary" onClick={() => setIa(true)}><Sparkles size={15} /> Preencher com IA</button>
            <button type="button" className="btn" onClick={() => setDocumentos(true)}><FileText size={15} /> Ler ponto ou contracheque</button>
            <button type="button" className="btn" onClick={() => arquivo.current?.click()}><FolderOpen size={15} /> Abrir .PJC ou cópia</button>
            <button type="button" className="btn btn-ghost" onClick={() => podeTrocar() && trocar(calculoVazio())}><RotateCcw size={15} /> Novo</button>
            <input ref={arquivo} type="file" accept=".pjc,.PJC,.json,application/json" hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                try {
                  if (/\.pjc$/i.test(f.name)) {
                    const { calc: lido, avisos } = await lerPjc(f);
                    if (podeTrocar()) trocar(lido, avisos, `Confira o que veio de "${f.name}"`);
                    return;
                  }
                  const c = lerCopia(await f.text());
                  if (podeTrocar()) trocar(c);
                } catch (x) {
                  setErro(x instanceof SyntaxError ? 'O arquivo não é uma cópia de cálculo trabalhista.' : (x as Error).message);
                }
              }} />
          </div>
        </div>
      </header>

      <main className="main-content">
        {erro && <div className="notice-box trab-erro" role="alert">{erro}</div>}
        {calc.fazendaPublica && (
          <div className="notice-box no-print">
            <strong>Este .PJC é de processo contra a Fazenda Pública.</strong> Esta página aplica os critérios do devedor privado, e o total
            abaixo não serve para ele. A atualização de créditos tem os critérios da Fazenda, com a EC nº 113/2021 e a EC nº 136/2025.
            <div className="trab-linha"><button type="button" className="btn btn-primary btn-sm" onClick={abrirCreditos}>Abrir com o critério da Fazenda Pública</button></div>
          </div>
        )}
        {aviso.length > 0 && (
          <div className="notice-box no-print">
            <strong>{origemAviso}</strong>
            <ul className="trab-lista">{aviso.map((a, i) => <li key={i}>{a}</li>)}</ul>
            <button type="button" className="btn btn-sm" onClick={() => setAviso([])}>Já conferi</button>
          </div>
        )}
        {intocado(calc) && (
          <p className="trab-intro no-print">
            Informe o contrato e as verbas. Os reflexos, a correção e os juros saem na hora, nos critérios do PJe-Calc.{' '}
            <button type="button" className="trab-abrir" onClick={() => arquivo.current?.click()}>Abrir um arquivo .PJC</button>{' '}
            ou{' '}
            <button type="button" className="trab-abrir" onClick={() => trocar(calculoExemplo())}>ver um exemplo preenchido</button>
          </p>
        )}
        <div className="no-print">
          <ContratoCard contrato={calc.contrato} onChange={(d) => mudar({ contrato: { ...calc.contrato, ...d } })} />
          <PedidosCard contrato={calc.contrato} pedidos={calc.pedidos} fgts={calc.fgtsSobreVerbas}
            onFgts={(fgtsSobreVerbas) => mudar({ fgtsSobreVerbas })} onChange={(pedidos) => mudar({ pedidos })} />
          <RescisaoCard calc={calc} onChange={(d) => mudar({ rescisorias: { ...calc.rescisorias, ...d } })} />
        </div>
        {imprimindo && (
          <p>
            Reclamante: {calc.contrato.reclamante || 'não informado'}<br />
            Reclamada: {calc.contrato.reclamada || 'não informada'}<br />
            {calc.contrato.processo && <>Processo: {calc.contrato.processo}<br /></>}
            Contrato de {formatDateBR(calc.contrato.admissao)} a{' '}
            {calc.contrato.motivo === 'ATIVO' ? 'hoje' : formatDateBR(calc.contrato.demissao)}. Ajuizamento em {formatDateBR(calc.contrato.ajuizamento)}.
          </p>
        )}
        {r && <ResultadoCard calc={adiado} r={r} imprimindo={imprimindo} onTaxaLegal={(taxaLegal) => mudar({ taxaLegal })} onRepouso={(repouso) => mudar({ repouso })} />}

        {pronto && (
          <section className="card no-print" aria-label="Exportar">
            <h2 className="card-title">5. Exportar</h2>
            <div className="trab-linha">
              <button type="button" className="btn btn-primary" onClick={exportarPjc}><Download size={15} /> Arquivo .PJC</button>
              <button type="button" className="btn" onClick={() => exportarExcel(calc, r).catch(() => setErro('Não foi possível gerar a planilha.'))}><FileSpreadsheet size={15} /> Excel</button>
              <button type="button" className="btn" onClick={() => window.print()}><Printer size={15} /> PDF</button>
              <button type="button" className="btn btn-ghost" onClick={() => baixar('calculo-trabalhista.json', JSON.stringify(calc), 'application/json')}>Cópia para continuar depois</button>
            </div>
            {exportado && (
              <div className="notice-box" role="status">
                <strong>No PJe-Calc</strong>
                <ol className="trab-lista">
                  <li>Abra Cálculo, Importar, e escolha o arquivo .PJC.</li>
                  <li>Confira as incidências de INSS e IR das verbas e acrescente honorários, se houver.</li>
                  <li>Em Operações, Liquidar, informe {formatDateBR(calc.contrato.liquidacao)} e liquide. O aviso de divergência entre valores e parâmetros é esperado, porque os valores vão mês a mês, e não impede a liquidação.</li>
                  {r.divergencia && calc.taxaLegal === 'BCB' && (
                    <li>O PJe-Calc usará a tabela dele na Taxa Legal: o total deve ficar perto de {formatBRL(r.divergencia.totalPjecalc)}, e não de {formatBRL(r.total)}.</li>
                  )}
                  <li>Exporte pelo PJe-Calc o arquivo já liquidado: é esse que se junta ao processo.</li>
                </ol>
              </div>
            )}
          </section>
        )}
      </main>

      {pronto && (
        <div className="trab-barra no-print">
          <span>Total bruto em {formatDateBR(adiado.contrato.liquidacao)}</span>
          <strong>{formatBRL(r.total)}</strong>
          <button type="button" className="btn btn-primary btn-sm" onClick={exportarPjc}><Download size={14} /> .PJC</button>
        </div>
      )}
      <footer className="site-footer">
        <div className="site-footer-inner">
          <p className="field-hint">
            O cálculo fica neste navegador e não é enviado a nenhum servidor, salvo se você usar a IA. Página sem vínculo com a Justiça do Trabalho.
          </p>
        </div>
      </footer>
      {documentos && (
        <DocumentosPainel calc={calc} onFechar={() => setDocumentos(false)}
          onAplicar={(c) => {
            trocar(c);
            setDocumentos(false);
          }} />
      )}
      {ia && (
        <IaPainel calc={calc} onFechar={() => setIa(false)}
          onAplicar={(c, alertas) => {
            trocar(c, alertas, 'A IA pediu conferência');
            setIa(false);
          }} />
      )}
    </div>
  );
};
