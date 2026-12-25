import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { formatBRL, formatDateBR, formatYMBR } from '../utils/format';
import type { Resultado, VerbaAtualizada } from './resultado';
import { RepousoEscolha } from './RepousoEscolha';
import { TaxaLegalEscolha } from './TaxaLegalEscolha';
import type { CalculoTrabalhista, CriterioRepouso, FonteTaxaLegal } from './types';

const fator = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 9, maximumFractionDigits: 9 });
const taxa = (v: number) => `${v.toLocaleString('pt-BR', { minimumFractionDigits: 4, maximumFractionDigits: 4 })}%`;

export const CRITERIOS = [
  'Correção: IPCA-E até a véspera do ajuizamento, SELIC até 29/08/2024 e IPCA desde 30/08/2024 (STF, ADC 58; TST, SDI-1, E-ED-RR-713-03.2010.5.04.0029; Lei nº 14.905/2024).',
  'Juros: TRD antes do ajuizamento, nenhum durante a SELIC e Taxa Legal desde 30/08/2024, sobre todo o valor corrigido, como faz o PJe-Calc. Nos meses em que a tabela dele difere da do Banco Central, a página mostra os dois valores e você escolhe.',
  'A correção começa no mês seguinte ao do vencimento (Súmula 381 do TST), inclui o mês da liquidação e divide por dias os meses em que o índice muda.',
  'Reflexos em férias já usufruídas: por falta das datas, no último mês do período concessivo.',
  'Divisor: o do contrato. Desde 16/12/2026, no máximo 210 e, desde 16/12/2027, no máximo 200 (EC nº 141/2026, art. 6º; Decreto nº 13.173/2026, art. 5º). No mês da mudança, as horas são divididas pelos dias de cada período.',
  'Repouso semanal: domingos e feriados nacionais fixados em lei, com o sábado como dia útil. Feriados locais não entram. Desde 16/12/2026, um sexto (Portaria MTE nº 2.041/2026, art. 11, § 7º) ou a contagem dos dois repousos, à escolha do usuário.',
  'O aumento do repouso semanal repercute em 13º, férias e aviso só no trabalho prestado desde 20/03/2023 (OJ 394 da SDI-1).',
  'FGTS: 8% das verbas salariais e do aviso. A multa de 40% ou 20% acompanha a correção de cada mês (OJ 42 da SDI-1).',
];

interface Props {
  calc: CalculoTrabalhista;
  r: Resultado;
  imprimindo: boolean;
  onTaxaLegal: (f: FonteTaxaLegal) => void;
  onRepouso: (c: CriterioRepouso) => void;
}

export const ResultadoCard: React.FC<Props> = ({
  calc,
  r,
  imprimindo,
  onTaxaLegal,
  onRepouso,
}) => (
  <section className="card" aria-label="Resultado">
    <h2 className="card-title">{imprimindo ? 'Resultado' : '4. Resultado'}</h2>
    {r.erros.length > 0 ? (
      <ul className="trab-lista">{r.erros.map((e) => <li key={e}>{e}</li>)}</ul>
    ) : r.verbas.length === 0 ? (
      <p className="field-hint">Acrescente uma verba ou marque as rescisórias.</p>
    ) : (
      <>
        {[...r.avisos, ...(r.faltantes.length ? [`Índice ainda não publicado, tratado como zero: ${r.faltantes.join(', ')}.`] : [])].map((a) => (
          <p key={a} className="notice-box trab-aviso"><AlertTriangle size={14} aria-hidden="true" /> {a}</p>
        ))}
        {r.repouso && <RepousoEscolha d={r.repouso} criterio={calc.repouso} onChange={onRepouso} />}
        {r.divergencia && <TaxaLegalEscolha d={r.divergencia} fonte={calc.taxaLegal} onChange={onTaxaLegal} />}
        <div className="table-wrap">
          <table className="dm-table trab-resultado">
            <thead>
              <tr><th>Verba</th><th className="num">Nominal</th><th className="num">Corrigido</th><th className="num">Juros</th><th className="num">Total</th></tr>
            </thead>
            <tbody>{r.verbas.map((v) => <Linha key={v.id} v={v} />)}</tbody>
            <tfoot>
              <tr>
                <th>Total bruto em {formatDateBR(calc.contrato.liquidacao)}</th>
                <td className="num">{formatBRL(r.nominal)}</td>
                <td className="num">{formatBRL(r.corrigido)}</td>
                <td className="num">{formatBRL(r.juros)}</td>
                <td className="num money">{formatBRL(r.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="field-hint trab-previa">
          É uma prévia do bruto, antes de INSS, IR, custas e honorários. O total oficial é o que o PJe-Calc apurar depois de importar o arquivo.
        </p>
        <details className="trab-mais" open={imprimindo || undefined}>
          <summary>Critérios do cálculo</summary>
          <ul className="trab-lista">{CRITERIOS.map((c) => <li key={c}>{c}</li>)}</ul>
        </details>
        {imprimindo && (
          <div className="trab-anexo">
            <h2 className="card-title">Mês a mês</h2>
            {r.verbas.map((v) => (
              <React.Fragment key={v.id}>
                <h3>{v.nome}</h3>
                <Meses v={v} />
              </React.Fragment>
            ))}
          </div>
        )}
      </>
    )}
  </section>
);

const Linha: React.FC<{ v: VerbaAtualizada }> = ({ v }) => {
  const [ver, setVer] = React.useState(false);
  return (
    <>
      <tr className={v.origem ? 'trab-reflexo' : undefined}>
        <td>
          <button type="button" className="trab-abrir" aria-expanded={ver} onClick={() => setVer(!ver)}>{v.nome}</button>
          <div className="field-hint">{v.memoria}</div>
        </td>
        <td className="num">{formatBRL(v.nominal)}</td>
        <td className="num">{formatBRL(v.corrigido)}</td>
        <td className="num">{formatBRL(v.juros)}</td>
        <td className="num money">{formatBRL(v.total)}</td>
      </tr>
      {ver && (
        <tr className="trab-detalhe no-print">
          <td colSpan={5}>
            <Meses v={v} />
          </td>
        </tr>
      )}
    </>
  );
};

const Meses: React.FC<{ v: VerbaAtualizada }> = ({ v }) => (
  <table className="dm-table">
    <thead>
      <tr>
        <th>Mês</th><th className="num">Devido</th><th className="num">Pago</th><th className="num">Fator</th>
        <th className="num">Corrigido</th><th className="num">Juros</th><th className="num">Total</th>
      </tr>
    </thead>
    <tbody>
      {v.ocorrencias.map((o) => (
        <tr key={o.ym}>
          <td>{formatYMBR(o.ym)}</td>
          <td className="num">{formatBRL(o.devido)}</td>
          <td className="num">{formatBRL(o.pago)}</td>
          <td className="num">{fator(o.fator)}</td>
          <td className="num">{formatBRL(o.corrigido)}</td>
          <td className="num">{formatBRL(o.juros)} ({taxa(o.taxa)})</td>
          <td className="num">{formatBRL(o.corrigido + o.juros)}</td>
        </tr>
      ))}
    </tbody>
  </table>
);
