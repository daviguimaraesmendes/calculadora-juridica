/** Contracheque: lê as rubricas e os totais do texto do PDF, por regras fixas e sem IA. */
import type { Celula } from './ponto';

export type TipoRubrica = 'vencimento' | 'desconto';

export interface Rubrica {
  nome: string;
  /** Quantidade ou percentual da coluna de referência. */
  referencia: string;
  valor: number;
  tipo: TipoRubrica;
}

export interface Contracheque {
  /** AAAA-MM, ou vazio quando não identificada. */
  competencia: string;
  salarioBase: number;
  rubricas: Rubrica[];
  /** Totais impressos no documento. Null quando não encontrados. */
  vencimentos: number | null;
  descontos: number | null;
  liquido: number | null;
  /** As rubricas lidas somam os totais impressos. */
  confere: boolean;
}

const DINHEIRO = /(?<![\d.,])-?\d{1,3}(?:\.\d{3})*,\d{2}(?!\d)/g;
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const DESCONTO =
  /\binss\b|\birrf?\b|imposto de renda|previd|vale[- ]?transp|\bv\.? ?t\.?\b|\bdesc|falta|atraso|pens[aã]o|sindica|adiant|empr[eé]st|consign|farm[aá]cia|plano|odonto|conv[eê]nio|copart|mensalidade|seguro de vida/i;
const VENCIMENTO = /devolu|reembolso|restitui|diferen[cç]a de|sal[aá]rio[- ]fam[ií]lia/i;
const FORA =
  /base|sal[aá]rio[- ]contr|contr\.? ?inss|f\.?g\.?t\.?s|faixa|dependente|\bcnpj\b|\bcpf\b|\bpis\b|admiss|conta|ag[eê]ncia|sal[aá]rio (?:hora|m[eê]s)/i;

const valorDe = (s: string) => Number(s.replace(/\./g, '').replace(',', '.'));
const cent = (n: number) => Math.round(n * 100) / 100;
const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function lerCompetencia(texto: string): string {
  const t = semAcento(texto);
  const nome = t.match(new RegExp(`\\b(${MESES.join('|')})[a-z]*\\.?\\s*(?:de|/|-)?\\s*(20\\d{2})\\b`));
  if (nome) return `${nome[2]}-${String(MESES.indexOf(nome[1]) + 1).padStart(2, '0')}`;
  const numero = t.match(/(?<![\d/])(0?[1-9]|1[0-2])\/(20\d{2})(?![\d/])/);
  if (numero) return `${numero[2]}-${numero[1].padStart(2, '0')}`;
  // "032026", sem barra, só vale perto do rótulo.
  const junto = t.match(/(?:mes\s*\/?\s*ano|competencia|referencia)[^\n]*(?:\n[^\n]*)?/)?.[0].match(/(?<!\d)(0[1-9]|1[0-2])(20\d{2})(?!\d)/);
  return junto ? `${junto[2]}-${junto[1]}` : '';
}

/** Valor ao lado do rótulo ou, quando a linha só tem rótulos, na mesma posição da linha seguinte. */
function lerTotal(linhas: string[], rotulo: RegExp): number | null {
  for (let i = 0; i < linhas.length; i++) {
    const m = linhas[i].match(rotulo);
    if (!m) continue;
    const depois = linhas[i].slice(m.index! + m[0].length).match(DINHEIRO);
    if (depois) return Math.abs(valorDe(depois[0]));
    const rotulos = linhas[i].split(/\s{2,}/);
    const abaixo = (linhas[i + 1] ?? '').split(/\s{2,}/);
    const valor = abaixo[rotulos.findIndex((r) => rotulo.test(r))]?.match(/^-?\d{1,3}(?:\.\d{3})*,\d{2}$/);
    if (rotulos.length > 1 && rotulos.length === abaixo.length && valor) return Math.abs(valorDe(valor[0]));
  }
  return null;
}

/** `linhas` traz uma página ou uma planilha, com as células de cada linha. */
export function lerContracheque(celulas: Celula[][]): Contracheque | null {
  const linhas = celulas.map((l) =>
    l.map((c) => (typeof c === 'number' ? c.toFixed(2).replace('.', ',') : typeof c === 'string' ? c : '')).join('  ').trim(),
  );
  const texto = linhas.join('\n');
  let vencimentos = lerTotal(linhas, /total\s*(?:de|dos)?\s*(?:vencimentos|proventos|vantagens|ganhos|cr[eé]ditos)|vencimentos\s*totais/i);
  let descontos = lerTotal(linhas, /total\s*(?:de|dos)?\s*(?:descontos|d[eé]bitos)|descontos\s*totais/i);
  const liquido = lerTotal(linhas, /l[ií]quido(?:\s*a\s*receber)?|valor\s*l[ií]quido|total\s*(?:a\s*)?receber/i);

  const lidas: Rubrica[] = [];
  const comCodigo: Rubrica[] = [];
  const vistas = new Set<string>();
  linhas.forEach((linha, i) => {
    const valores = [...linha.matchAll(DINHEIRO)];
    if (!valores.length) return;
    const antes = linha.slice(0, valores[0].index).trim();
    // "Totais 3.738,64 547,50", na ordem das colunas.
    if (/^tota(?:l|is)(?: geral)?:?$/i.test(antes) && valores.length >= 2) {
      vencimentos ??= valorDe(valores[0][0]);
      descontos ??= valorDe(valores[1][0]);
      return;
    }
    // Linha só com valores logo abaixo dos rótulos de totais.
    if (!antes && valores.length >= 2 && /total/i.test(linhas[i - 1] ?? '')) {
      vencimentos ??= valorDe(valores[0][0]);
      descontos ??= valorDe(valores[1][0]);
      return;
    }
    const nome = antes
      .replace(/^\d{1,6}\s*[-–.]?\s+/, '')
      .replace(/\s+\d+(?::\d{2})?\s*(?:h|hs|d)?$/i, '')
      .replace(/\s{2,}.*$/, '')
      .trim();
    // "I.N.S.S." vira "INSS"
    const sigla = nome.replace(/\b([a-z])\.(?=[a-z]\b)/gi, '$1');
    if (!/[a-zà-ú]{2}/i.test(sigla) || /tota(?:l|is)|l[ií]quido/i.test(linha)) return;
    const temCodigo = /^\d{1,6}\s/.test(antes);
    if (FORA.test(sigla) && !(temCodigo && /^sal[aá]rio/i.test(sigla))) return;
    const valor = Math.abs(valorDe(valores[valores.length - 1][0]));
    if (!valor) return;
    // Muitos contracheques trazem duas vias iguais na mesma página.
    const chave = `${linha.replace(/\s+/g, ' ')}`;
    if (vistas.has(chave)) return;
    vistas.add(chave);
    // Contracheques públicos trazem o sinal depois do valor: "3.242,70 -"
    const ultimo = valores[valores.length - 1];
    const sinal = linha.slice(ultimo.index + ultimo[0].length).match(/^\s*([+-])\s*$/)?.[1];
    const tipo = sinal ? (sinal === '-' ? 'desconto' : 'vencimento') : DESCONTO.test(sigla) && !VENCIMENTO.test(sigla) ? 'desconto' : 'vencimento';
    const referencia = valores.length > 1 ? valores[0][0] : (antes.match(/(\d+(?::\d{2})?)\s*(?:h|hs|d)?$/i)?.[1] ?? '');
    lidas.push({ nome: nome.slice(0, 60), referencia, valor, tipo });
    if (temCodigo) comCodigo.push(lidas[lidas.length - 1]);
  });
  if (!lidas.length) return null;

  const perto = (a: number, b: number | null) => b !== null && Math.abs(a - b) < 0.02;
  const bate = (r: Rubrica[]) => perto(somar(r).vencimentos, vencimentos) && perto(somar(r).descontos, descontos);
  // Valor do cabeçalho não tem código: sai quando só as rubricas com código somam os totais
  const rubricas = !bate(lidas) && bate(comCodigo) ? comCodigo : lidas;
  const base = rubricas.find((r) => r.tipo === 'vencimento' && /^sal[aá]rio(?!.*(?:fam|matern|13|d[eé]cimo))|dias (?:trabalhados|normais)|horas normais|vencimento b[aá]sico|^vencimento\/sal[aá]rio|ordenado/i.test(r.nome));
  return {
    competencia: lerCompetencia(texto),
    // O rótulo do rodapé: na linha da rubrica, o primeiro número é a quantidade de dias.
    salarioBase: lerTotal(linhas.filter((l) => !/^\d{1,6}\s/.test(l)), /sal[aá]rio[- ]base(?!\s*(?:do\s*)?(?:inss|irrf?|fgts))/i) ?? base?.valor ?? 0,
    rubricas,
    vencimentos,
    descontos,
    liquido,
    confere: bate(rubricas),
  };
}

export function somar(rubricas: Rubrica[]): { vencimentos: number; descontos: number; liquido: number } {
  const de = (tipo: TipoRubrica) => cent(rubricas.filter((r) => r.tipo === tipo).reduce((t, r) => t + r.valor, 0));
  const vencimentos = de('vencimento');
  const descontos = de('desconto');
  return { vencimentos, descontos, liquido: cent(vencimentos - descontos) };
}

/** Rubricas pagas de horas extras, para abater do que é devido. */
export const horasExtrasPagas = (c: Contracheque): number =>
  cent(
    c.rubricas
      .filter((r) => r.tipo === 'vencimento' && /h(?:oras?|\.)?\s*extras?|\bh\.? ?e\.?\b|extraordin/i.test(r.nome) && !/dsr|repouso|reflexo/i.test(r.nome))
      .reduce((t, r) => t + r.valor, 0),
  );
