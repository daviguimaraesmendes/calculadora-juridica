import type { Celula } from './ponto';

/** Arquivo lido no navegador: páginas do PDF ou abas da planilha, em linhas de células. */
export interface Documento {
  nome: string;
  paginas: Celula[][][];
  /** Conteúdo integral dos arquivos de texto, como o AFD. */
  texto: string;
}

const MAXIMO = 60 * 1024 * 1024;

export async function lerDocumento(arquivo: File): Promise<Documento> {
  if (arquivo.size > MAXIMO) throw new Error('O arquivo passa de 60 MB. Separe por período e tente de novo.');
  const nome = arquivo.name;
  if (/\.pdf$/i.test(nome)) return { nome, texto: '', paginas: await lerPdf(arquivo) };
  if (/\.(xlsx|xlsm|xls|ods)$/i.test(nome)) return { nome, texto: '', paginas: await lerPlanilha(arquivo) };
  if (/\.(txt|afd|csv|tsv)$/i.test(nome)) {
    const texto = decodificar(await arquivo.arrayBuffer());
    const linhas = texto.split(/\r?\n/).filter((l) => l.trim());
    const separador = [';', '\t', ','].find((s) => linhas.slice(0, 5).some((l) => l.split(s).length > 2));
    return { nome, texto, paginas: [linhas.map((l) => (separador ? l.split(separador).map((c) => c.replace(/^"|"$/g, '')) : [l]))] };
  }
  throw new Error('Use PDF, planilha (.xlsx, .xls, .ods ou .csv) ou o arquivo .txt do relógio de ponto.');
}

/** UTF-8 ou, se os bytes não forem válidos, Windows-1252, comum nos relógios. */
function decodificar(dados: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(dados);
  } catch {
    return new TextDecoder('windows-1252').decode(dados);
  }
}

async function lerPlanilha(arquivo: File): Promise<Celula[][][]> {
  const XLSX = await import('xlsx');
  const pasta = XLSX.read(await arquivo.arrayBuffer(), { type: 'array', dense: true });
  return pasta.SheetNames.map((aba) =>
    XLSX.utils.sheet_to_json<Celula[]>(pasta.Sheets[aba], { header: 1, raw: true, defval: null, blankrows: false }),
  );
}

/** Texto do PDF com a posição na página como aparece na tela. O y cresce para cima. */
export interface Trecho {
  texto: string;
  x: number;
  y: number;
  largura: number;
}

const lerPdf = async (arquivo: File): Promise<Celula[][][]> => (await lerTrechos(arquivo)).map(emLinhas);

/** Trechos de texto de cada página do PDF. */
export async function lerTrechos(arquivo: File): Promise<Trecho[][]> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()), isEvalSupported: false }).promise;
  const paginas: Trecho[][] = [];
  let caracteres = 0;
  for (let n = 1; n <= doc.numPages; n++) {
    const pagina = await doc.getPage(n);
    const conteudo = await pagina.getTextContent();
    const giro = pagina.getViewport({ scale: 1 }).transform;
    const trechos: Trecho[] = [];
    for (const item of conteudo.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      trechos.push({ texto: item.str, ...posicao(item.transform, giro), largura: item.width });
      caracteres += item.str.length;
    }
    paginas.push(trechos);
  }
  await doc.destroy();
  if (caracteres < 20) {
    throw new Error('Este PDF é uma imagem digitalizada, sem texto para ler. Peça o arquivo original ou use a opção de colar as marcações.');
  }
  return paginas;
}

/** Aplica a rotação da página à posição do trecho. */
export function posicao(item: number[], giro: number[]): { x: number; y: number } {
  const [, , , , e, f] = item;
  return { x: giro[0] * e + giro[2] * f + giro[4], y: -(giro[1] * e + giro[3] * f + giro[5]) };
}

/** Junta os trechos da mesma altura e separa as células pelos espaços entre eles. */
export function emLinhas(trechos: Trecho[]): string[][] {
  const ordenados = [...trechos].sort((a, b) => b.y - a.y || a.x - b.x);
  const grupos: Trecho[][] = [];
  for (const t of ordenados) {
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && Math.abs(ultimo[0].y - t.y) <= 3) ultimo.push(t);
    else grupos.push([t]);
  }
  return grupos.map((grupo) => {
    const celulas: string[] = [];
    let fim = -Infinity;
    for (const t of grupo.sort((a, b) => a.x - b.x)) {
      const espaco = t.x - fim;
      if (!celulas.length || espaco > 6) celulas.push(t.texto.trim());
      else celulas[celulas.length - 1] += (espaco > 1.5 ? ' ' : '') + t.texto;
      fim = t.x + t.largura;
    }
    return celulas;
  });
}
