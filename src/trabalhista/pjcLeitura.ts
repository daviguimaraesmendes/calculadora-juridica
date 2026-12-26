/**
 * Abre um .PJC feito no PJe-Calc ou por outro programa: dados do contrato e valores mês a mês de cada verba.
 * INSS, IR, custas e honorários do arquivo não são lidos.
 */
import { calculoVazio, novoPedido } from './padrao';
import type { CalculoTrabalhista, Pedido } from './types';

export interface No {
  nome: string;
  texto: string;
  filhos: No[];
}

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const desescapar = (s: string) =>
  s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (tudo, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENTIDADES[e] ?? tudo)
  );

/** O XML do PJe-Calc não usa espaços de nome nem CDATA; atributos são ignorados. */
export function lerXml(xml: string): No {
  const raiz: No = { nome: '', texto: '', filhos: [] };
  const pilha = [raiz];
  for (const [, fecha, nome, vazia, texto] of xml.matchAll(/<(\/?)([A-Za-z_][\w.-]*)[^<>]*?(\/?)>([^<]*)/g)) {
    const topo = pilha[pilha.length - 1];
    if (fecha) {
      if (pilha.length < 2 || topo.nome !== nome) throw new Error('O arquivo .PJC está corrompido.');
      pilha.pop();
      continue;
    }
    const no: No = { nome, texto: desescapar(texto), filhos: [] };
    topo.filhos.push(no);
    if (!vazia) pilha.push(no);
  }
  if (pilha.length !== 1 || !raiz.filhos.length) throw new Error('O arquivo .PJC está corrompido.');
  return raiz.filhos[0];
}

const filho = (no: No | undefined, ...caminho: string[]): No | undefined =>
  caminho.reduce<No | undefined>((n, nome) => n?.filhos.find((f) => f.nome === nome), no);

/** Primeiro nó com o nome, em qualquer nível, sem entrar nas verbas. */
function achar(no: No, nome: string): No | undefined {
  for (const f of no.filhos) {
    if (f.nome === nome) return f;
    const n = f.nome === 'verbas' ? undefined : achar(f, nome);
    if (n) return n;
  }
  return undefined;
}

const texto = (no: No | undefined, ...caminho: string[]): string => {
  const t = filho(no, ...caminho)?.texto.trim() ?? '';
  return t === 'null' ? '' : t;
};
const numero = (no: No | undefined, ...caminho: string[]): number => Number(texto(no, ...caminho)) || 0;

/** Milissegundos no fuso de Brasília; o horário de verão antigo desloca uma hora. */
function data(no: No | undefined, ...caminho: string[]): string {
  const t = texto(no, ...caminho);
  return /^-?\d+$/.test(t) ? new Date(+t - 2 * 3_600_000).toISOString().slice(0, 10) : '';
}

export interface LeituraPjc {
  calc: CalculoTrabalhista;
  avisos: string[];
}

export function interpretarPjc(raiz: No): LeituraPjc {
  if (raiz.nome !== 'Calculo') throw new Error('O arquivo não é um cálculo do PJe-Calc.');
  const avisos: string[] = [];
  const base = calculoVazio();
  const processo = filho(raiz, 'processo', 'Processo');
  const id = filho(processo, 'identificador', 'IdentificadorDoProcesso');
  const n = (campo: string, casas: number) => String(numero(id, campo)).padStart(casas, '0');
  const cnj = numero(id, 'numero')
    ? `${n('numero', 7)}-${n('digito', 2)}.${n('ano', 4)}.5.${n('regiao', 2)}.${n('vara', 4)}`
    : '';

  // As verbas têm nome e ocorrências, seja qual for o tipo: calculada, informada ou reflexo.
  const verbas: No[] = [];
  const procurar = (no: No) => {
    if (filho(no, 'nome') && filho(no, 'ocorrencias') && no.filhos.length > 5) verbas.push(no);
    for (const f of no.filhos) if (!['OcorrenciaDeVerba', 'ocorrenciaOriginal'].includes(f.nome)) procurar(f);
  };
  for (const f of raiz.filhos) if (f.nome === 'verbas') procurar(f);

  const pedidos: Pedido[] = [];
  let comFgts = 0;
  let salariais = 0;
  const ordenadas = verbas.sort((a, b) => numero(a, 'ordem') - numero(b, 'ordem'));
  for (const v of ordenadas) {
    if (texto(v, 'ativo') === 'false') continue;
    const valorPorMes: Record<string, number> = {};
    // Opção da verba no PJe-Calc: mês pago a maior vale zero e não reduz os demais
    const zeraNegativo = texto(v, 'zeraValorNegativo') === 'true';
    for (const o of filho(v, 'ocorrencias')!.filhos.flatMap((l) => l.filhos)) {
      if (o.nome !== 'OcorrenciaDeVerba' || texto(o, 'ativo') === 'false') continue;
      const ym = data(o, 'dataInicial').slice(0, 7);
      const bruta = numero(o, 'devido') - numero(o, 'pago');
      const diferenca = zeraNegativo ? Math.max(0, bruta) : bruta;
      if (ym && diferenca) valorPorMes[ym] = Math.round(((valorPorMes[ym] ?? 0) + diferenca) * 100) / 100;
    }
    if (!Object.keys(valorPorMes).length) continue;
    const salarial = texto(v, 'incidenciaINSS') === 'true';
    if (salarial) salariais++;
    if (texto(v, 'incidenciaFGTS') === 'true') comFgts++;
    const assunto = Number(texto(v, 'assuntoCnj', 'AssuntoCnj', 'externalRef')) || undefined;
    pedidos.push(
      novoPedido('MENSAL', {
        nome: texto(v, 'nome').slice(0, 80) || 'Verba sem nome',
        salarial,
        valorPorMes,
        assunto,
        caracteristica: texto(v, 'caracteristica') === 'DECIMO_TERCEIRO_SALARIO' ? 'DECIMO_TERCEIRO_SALARIO' : 'COMUM',
      })
    );
  }
  if (!pedidos.length) throw new Error('Este .PJC não traz verbas com valores. Gere as ocorrências no PJe-Calc e exporte de novo.');

  const atualizacao = achar(raiz, 'ParametrosDeAtualizacao');
  const fazendaPublica = /FAZENDA/.test(texto(atualizacao, 'juros') + texto(atualizacao, 'indiceTrabalhista'));
  const demissao = data(raiz, 'dataDemissao');
  const ultima = numero(raiz, 'valorUltimaRemuneracao') || numero(raiz, 'valorMaiorRemuneracao');
  avisos.push('A forma de saída não vem no arquivo: confira no contrato.');
  if (ultima) avisos.push('O salário lido é a última remuneração informada no arquivo, e as verbas não dependem dele.');
  if (comFgts && comFgts < salariais) avisos.push('No arquivo, só parte das verbas tem FGTS. Aqui, ele é calculado sobre todas as salariais.');
  if (!ultima) avisos.push('O arquivo não traz o salário. As verbas lidas não dependem dele, mas preencha se for acrescentar outras.');
  if (!fazendaPublica) avisos.push('A correção e os juros são os desta página, e não os escolhidos no arquivo.');
  avisos.push('INSS, imposto de renda, custas e honorários do arquivo não foram lidos.');

  return {
    avisos,
    calc: {
      ...base,
      contrato: {
        ...base.contrato,
        reclamante: texto(processo, 'reclamante', 'Reclamante', 'nome'),
        reclamada: texto(processo, 'reclamado', 'Reclamado', 'nome'),
        processo: cnj,
        municipio: Number(texto(raiz, 'municipio', 'Municipio', 'externalRef')) || null,
        admissao: data(raiz, 'dataAdmissao'),
        demissao,
        ajuizamento: data(raiz, 'dataAjuizamento'),
        liquidacao: data(raiz, 'dataDeLiquidacao') || base.contrato.liquidacao,
        motivo: demissao ? 'SEM_JUSTA_CAUSA' : 'ATIVO',
        salarios: [{ desde: '', valor: ultima }],
        divisor: numero(raiz, 'valorCargaHorariaPadrao') || 220,
        // Os valores já vêm apurados: a prescrição do arquivo foi aplicada na origem.
        aplicarPrescricao: false,
      },
      pedidos,
      fgtsSobreVerbas: comFgts > 0,
      ...(fazendaPublica ? { fazendaPublica } : {}),
    },
  };
}

/** Primeiro arquivo do ZIP, pelo diretório central. */
export async function abrirZip(dados: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const v = new DataView(dados.buffer, dados.byteOffset, dados.byteLength);
  let fim = dados.length - 22;
  while (fim >= 0 && v.getUint32(fim, true) !== 0x06054b50) fim--;
  if (fim < 0) throw new Error('O arquivo não é um .PJC válido.');
  const central = v.getUint32(fim + 16, true);
  if (central + 46 > dados.length || v.getUint32(central, true) !== 0x02014b50) throw new Error('O arquivo não é um .PJC válido.');
  const metodo = v.getUint16(central + 10, true);
  const tamanho = v.getUint32(central + 20, true);
  const local = v.getUint32(central + 42, true);
  const inicio = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
  const conteudo = dados.slice(inicio, inicio + tamanho);
  if (metodo === 0) return conteudo;
  if (metodo !== 8) throw new Error('A compactação deste .PJC não é reconhecida.');
  const fluxo = new Blob([conteudo]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(fluxo).arrayBuffer());
}

export async function lerPjc(arquivo: Blob): Promise<LeituraPjc> {
  const dados = new Uint8Array(await arquivo.arrayBuffer());
  const xml = dados[0] === 0x50 && dados[1] === 0x4b ? await abrirZip(dados) : dados;
  const inicio = new TextDecoder('latin1').decode(xml.slice(0, 100));
  return interpretarPjc(lerXml(new TextDecoder(/utf-8/i.test(inicio) ? 'utf-8' : 'windows-1252').decode(xml)));
}
