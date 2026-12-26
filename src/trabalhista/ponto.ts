/**
 * Cartão de ponto: lê as marcações de AFD, planilha ou texto e apura horas extras, noturnas e intervalos.
 * Regras fixas, sem IA. Datas em AAAA-MM-DD; horários em minutos contados da meia-noite do dia da entrada.
 */

export type Celula = string | number | boolean | Date | null;

export interface DiaPonto {
  data: string;
  /** Entradas e saídas alternadas. Depois da meia-noite, passam de 1440. */
  marcas: number[];
  /** O cartão indica marcação faltando no dia. */
  falta?: boolean;
}

export interface Trabalhador {
  /** CPF ou PIS que identifica a pessoa no arquivo do relógio. */
  id: string;
  nome: string;
  dias: DiaPonto[];
}

/* -------------------------------------- Datas -------------------------------------- */

const pad = (n: number) => String(n).padStart(2, '0');
const DIA = 86_400_000;
const numeroDoDia = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DIA;
const isoDoDia = (n: number) => new Date(n * DIA).toISOString().slice(0, 10);
const semanaDe = (iso: string) => new Date(numeroDoDia(iso) * DIA).getUTCDay();

function montarData(d: number, m: number, a: number): string | null {
  const ano = a < 100 ? 2000 + a : a;
  if (ano < 1980 || ano > 2100 || m < 1 || m > 12 || d < 1) return null;
  const iso = `${ano}-${pad(m)}-${pad(d)}`;
  return isoDoDia(numeroDoDia(iso)) === iso ? iso : null;
}

/** Leis nº 662/1949, 6.802/1980 e 14.759/2023. */
export function feriadoNacional(iso: string): boolean {
  const md = iso.slice(5);
  if (md === '11-20') return iso >= '2024-01-01';
  return ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '12-25'].includes(md);
}

/** Dias úteis, com os sábados, e repousos do mês, com os feriados nacionais. */
export function diasDoMes(ym: string): { uteis: number; repousos: number } {
  let uteis = 0;
  let repousos = 0;
  for (let n = numeroDoDia(`${ym}-01`); isoDoDia(n).startsWith(ym); n++) {
    if (semanaDe(isoDoDia(n)) === 0 || feriadoNacional(isoDoDia(n))) repousos++;
    else uteis++;
  }
  return { uteis, repousos };
}

/* --------------------------------------- AFD --------------------------------------- */

// Portaria MTE nº 1.510/2009: NSR (9), tipo 3, data (8), hora (4) e PIS (12).
const MARCA_1510 = /^\d{9}3(\d{2})(\d{2})(\d{4})(\d{2})(\d{2})(\d{12})/;
// Portaria MTP nº 671/2021: NSR (9), tipo 3 ou 7, data e hora com fuso (24) e CPF (12).
const MARCA_671 = /^\d{9}[37](\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):\d{2}[+-]\d{4}(\d{12})/;
const PESSOA_1510 = /^\d{9}5\d{12}[IAE](\d{12})(.{1,52})/;
const PESSOA_671 = /^\d{9}5\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{4}[IAE](\d{12})(.{1,52})/;

export const pareceAfd = (texto: string): boolean =>
  texto.split(/\r?\n/, 400).some((l) => MARCA_1510.test(l) || MARCA_671.test(l));

export function lerAfd(texto: string): Trabalhador[] {
  const marcas = new Map<string, number[]>();
  const nomes = new Map<string, string>();
  for (const linha of texto.split(/\r?\n/)) {
    const antiga = linha.match(MARCA_1510);
    const nova = antiga ? null : linha.match(MARCA_671);
    const m = antiga ? [antiga[3], antiga[2], antiga[1], antiga[4], antiga[5], antiga[6]] : nova?.slice(1);
    if (m) {
      const data = montarData(+m[2], +m[1], +m[0]);
      if (!data || +m[3] > 23 || +m[4] > 59) continue;
      const lista = marcas.get(m[5]) ?? [];
      lista.push(numeroDoDia(data) * 1440 + +m[3] * 60 + +m[4]);
      marcas.set(m[5], lista);
      continue;
    }
    const pessoa = linha.match(PESSOA_671) ?? linha.match(PESSOA_1510);
    if (pessoa) nomes.set(pessoa[1], pessoa[2].trim());
  }
  return [...marcas]
    .map(([id, lista]) => ({ id, nome: nomes.get(id) ?? '', dias: agrupar(lista) }))
    .sort((a, b) => (a.nome || a.id).localeCompare(b.nome || b.id));
}

/** Separa marcações soltas em jornadas, inclusive as que passam da meia-noite. */
export function agrupar(instantes: number[]): DiaPonto[] {
  const ordenados = [...new Set(instantes)].sort((a, b) => a - b);
  const dias: DiaPonto[] = [];
  let atual: number[] = [];
  const fechar = () => {
    if (!atual.length) return;
    const dia = Math.floor(atual[0] / 1440);
    dias.push({ data: isoDoDia(dia), marcas: atual.map((t) => t - dia * 1440) });
    atual = [];
  };
  for (const t of ordenados) {
    if (atual.length) {
      const pausa = t - atual[atual.length - 1];
      if (pausa >= 13 * 60 || (atual.length % 2 === 0 && pausa >= 8 * 60)) fechar();
    }
    atual.push(t);
  }
  fechar();
  return dias;
}

/* ------------------------------ Planilha, PDF e texto ------------------------------ */

const HORARIO = /(?<![\d:.,/+-])([01]?\d|2[0-3])[:h]([0-5]\d)(?::[0-5]\d)?(?![\d:])/g;
const DATA_CHEIA = /(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)|(\d{4})-(\d{2})-(\d{2})/;
const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const CABECALHO = /^(entrada|sa[ií]da|(?:ent|sai)\.?\s*\d*\b|e\.? ?\d|s\.? ?\d|in[ií]cio|fim|retorno|volta|marca[cç]|batida)/i;
/** Horário previsto entre parênteses, como "DESC(00:00 - 23:59)", e saldo seguido de C, que não são marcações. */
const PREVISTO = /\([^()]*\d:\d\d[^()]*\)|\d{1,3}:\d\dC\b/g;
/** Falta com todas as marcações tracejadas; os horários que sobram na linha são totais. */
const SEM_MARCACAO = /^(?:-{3,}\s*){2,}$/;
const NAO_E_DIA = /emiss[aã]o|emitid|impress|gerad[oa]|admiss|assinatura|p[aá]gina/i;

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Datas e horas da planilha chegam como número de série. */
function textoDaCelula(c: Celula): string {
  if (c === null || c === undefined || typeof c === 'boolean') return '';
  if (typeof c === 'number') {
    const minutos = Math.round((c % 1) * 1440);
    const hora = `${pad(Math.floor(minutos / 60))}:${pad(minutos % 60)}`;
    if (c > 0 && c < 1) return hora;
    if (c >= 29221 && c < 80000) {
      const iso = isoDoDia(Math.floor(c) - 25569);
      return `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}${minutos ? ` ${hora}` : ''}`;
    }
    return String(c);
  }
  if (c instanceof Date) return '';
  return c.trim();
}

function dataCheia(texto: string): string | null {
  const m = texto.match(DATA_CHEIA);
  if (!m) return null;
  return m[4] ? montarData(+m[6], +m[5], +m[4]) : montarData(+m[1], +m[2], +m[3]);
}

/** Mês de referência das linhas que só trazem o dia. */
interface Periodo {
  de: string;
  ate: string;
}

function lerPeriodo(linha: string): Periodo | null {
  const datas = [...linha.matchAll(new RegExp(DATA_CHEIA, 'g'))].map((m) => dataCheia(m[0])).filter((d): d is string => !!d);
  const dias = datas.length >= 2 ? numeroDoDia(datas[1]) - numeroDoDia(datas[0]) : 0;
  if (dias >= 20 && dias <= 45) return { de: datas[0], ate: datas[1] };
  if (datas.length) return null;
  const limpa = semAcento(linha.toLowerCase());
  const nome = limpa.match(new RegExp(`(${MESES.join('|')})\\s*(?:de|/|-)?\\s*(20\\d{2})`));
  const numero = limpa.match(/(?<![\d/])(0?[1-9]|1[0-2])\/(20\d{2})(?![\d/])/);
  const mes = nome ? MESES.indexOf(nome[1]) + 1 : numero ? +numero[1] : 0;
  const ano = nome?.[2] ?? numero?.[2];
  if (!mes || !ano) return null;
  const de = `${ano}-${pad(mes)}-01`;
  return { de, ate: isoDoDia(Date.UTC(+ano, mes, 0) / DIA) };
}

/** Data no começo da linha: completa, dia e mês, ou só o dia com o nome da semana. */
function dataDaLinha(celulas: string[], periodo: Periodo | null): string | null {
  const inicio = celulas.slice(0, 3).join('  ').slice(0, 40);
  if (NAO_E_DIA.test(inicio)) return null;
  const cheia = inicio.match(DATA_CHEIA);
  if (cheia) return cheia.index! <= 14 ? dataCheia(inicio) : null;
  if (!periodo) return null;
  const curta = inicio.match(/^\D{0,12}(\d{1,2})\/(\d{1,2})(?![\d/])/);
  if (curta) {
    const [d, m] = [+curta[1], +curta[2]];
    return m === +periodo.ate.slice(5, 7) ? montarData(d, m, +periodo.ate.slice(0, 4)) : montarData(d, m, +periodo.de.slice(0, 4));
  }
  const so = semAcento(inicio.toLowerCase()).match(/^(?:(?:seg|ter|qua|qui|sex|sab|dom)[a-z-]*\s+)?(\d{1,2})(?=\s|$|\s?-\s?(?:seg|ter|qua|qui|sex|sab|dom))/);
  if (!so) return null;
  const base = +so[1] >= +periodo.de.slice(8) ? periodo.de : periodo.ate;
  return montarData(+so[1], +base.slice(5, 7), +base.slice(0, 4));
}

/**
 * Horários de uma linha em sequência. Para quando o próximo deixa de fazer sentido como marcação, o que afasta as
 * colunas de totais que vêm depois.
 */
export function sequencia(horarios: number[], maximo = 0): number[] {
  const out: number[] = [];
  for (const h of horarios) {
    if (maximo && out.length >= maximo) break;
    const anterior = out[out.length - 1];
    if (anterior === undefined) {
      out.push(h);
      continue;
    }
    if (h === anterior % 1440) continue;
    let t = h + Math.floor(anterior / 1440) * 1440;
    if (t < anterior) t += 1440;
    // Virada da meia-noite só com pausa curta ou trabalho noturno; total de horas não entra.
    if (Math.floor(t / 1440) > Math.floor(anterior / 1440) && (anterior % 1440 < 17 * 60 || t - anterior > 9 * 60)) break;
    out.push(t);
  }
  return out;
}

/**
 * Quando todas as marcações do dia vêm juntas em uma célula, as células seguintes trazem totais (extras, previstas,
 * trabalhadas). Só continua marcação o que ainda está em ordem crescente.
 */
function semTotais(porCelula: number[][], todos: number[]): number[] {
  const i = porCelula.findIndex((c) => c.length >= 4);
  if (i < 0 || porCelula.slice(0, i).some((c) => c.length)) return todos;
  const out = [...porCelula[i]];
  for (const h of porCelula.slice(i + 1).flat()) {
    if (h <= out[out.length - 1]) break;
    out.push(h);
  }
  return out;
}

/** A mesma data pode vir em duas emissões do cartão. Repetição ou versão corrigida não é outra jornada. */
function juntarLinha(linhas: LinhaDoDia[], nova: LinhaDoDia): LinhaDoDia[] {
  const i = linhas.findIndex(
    (l) => l.horarios.length > 1 && l.horarios.filter((h) => nova.horarios.includes(h)).length * 2 >= Math.min(l.horarios.length, nova.horarios.length),
  );
  if (i < 0) return [...linhas, nova];
  return nova.horarios.length > linhas[i].horarios.length ? linhas.map((l, k) => (k === i ? nova : l)) : linhas;
}

interface LinhaDoDia {
  horarios: number[];
  falta: boolean;
}

export interface LeituraPonto {
  dias: DiaPonto[];
  /** Linhas com data e horário que não puderam ser usadas. */
  ignoradas: string[];
}

/** `maximo` limita as marcações por dia, para cartões com colunas de totais. Zero decide sozinho. */
export function lerLinhas(linhas: Celula[][], maximo = 0): LeituraPonto {
  let periodo: Periodo | null = null;
  let colunas: number[] | null = null;
  // Barras até a última coluna de entrada ou saída: depois delas vêm atrasos, faltas e abonos.
  let barras = 0;
  const porDia = new Map<string, LinhaDoDia[]>();
  const ignoradas: string[] = [];
  for (const linha of linhas) {
    const celulas = linha.map(textoDaCelula);
    const cabecalho = celulas.flatMap((c, i) => (CABECALHO.test(c) && !/\d:\d/.test(c) ? [i] : []));
    if (cabecalho.length >= 2) {
      // Tabela de abonos no rodapé: "Cód. Abono, Descrição, Início, Fim".
      if (/^c[oó]d/i.test(celulas.find(Boolean) ?? '')) continue;
      colunas = cabecalho;
      const barrasEm = (s: string) => s.split('|').length - 1;
      const ate = barrasEm(celulas.slice(0, cabecalho[cabecalho.length - 1] + 1).join(' '));
      barras = barrasEm(celulas.join(' ')) > ate ? ate + 1 : 0;
      continue;
    }
    const texto = celulas.join('  ').trim();
    const intervalo = lerPeriodo(texto);
    if (intervalo && !/\d:\d\d.*\d:\d\d/.test(texto)) {
      periodo = intervalo;
      continue;
    }
    const data = dataDaLinha(celulas.filter(Boolean), periodo);
    const ler = (s: string) => [...s.matchAll(HORARIO)].map((m) => +m[1] * 60 + +m[2]);
    const util = barras ? texto.split('|').slice(0, barras).join('|') : texto;
    const semData = util.replace(DATA_CHEIA, ' ').replace(PREVISTO, ' ');
    // As posições das colunas só valem quando a linha está alinhada ao cabeçalho.
    const porColuna = !barras && colunas && colunas[colunas.length - 1] < celulas.length ? ler(colunas.map((i) => celulas[i]).join('  ').replace(PREVISTO, ' ')) : [];
    const horarios = porColuna.length >= 2 ? porColuna : semTotais(util === texto ? celulas.map((c) => ler(c.replace(DATA_CHEIA, ' ').replace(PREVISTO, ' '))) : [], ler(semData));
    if (!data) {
      if (horarios.length >= 2 && /^\W*\d{1,2}(?!\d)/.test(texto)) ignoradas.push(texto.slice(0, 120));
      continue;
    }
    // Folga impressa só com o total zerado: "06-DOM 00:00".
    if (horarios.some((h) => h > 0) && !celulas.some((c) => SEM_MARCACAO.test(c))) porDia.set(data, juntarLinha(porDia.get(data) ?? [], { horarios, falta: /(?<!\S)\*(?!\S)/.test(semData) }));
  }
  // Uma marcação por linha é registro solto do relógio: agrupa pelas pausas.
  const listas = [...porDia.values()];
  const soltas = listas.flat().length > 0 && listas.flat().every((l) => l.horarios.length === 1) && listas.some((l) => l.length > 1);
  const dias = soltas
    ? agrupar([...porDia].flatMap(([data, l]) => l.flatMap((d) => d.horarios).map((h) => numeroDoDia(data) * 1440 + h)))
    : [...porDia].map(([data, l]) => {
        const dia: DiaPonto = { data, marcas: sequencia(l.flatMap((d) => d.horarios), maximo) };
        return l.some((d) => d.falta) ? { ...dia, falta: true } : dia;
      });
  return { dias: dias.sort((a, b) => a.data.localeCompare(b.data)), ignoradas };
}

/* ------------------------------------- Apuração ------------------------------------- */

export interface CriteriosPonto {
  /** Limite diário, em minutos. */
  diaria: number;
  /** Limite semanal, em minutos. Zero dispensa, como na escala 12x36. */
  semanal: number;
  /** Aplica 42 e 40 horas semanais desde 16/12/2026 e 16/12/2027 (EC nº 141/2026). */
  ec141: boolean;
  /** Domingos e feriados nacionais sem folga compensatória: todas as horas a 100%. */
  repouso100: boolean;
  /** Variação de até 10 minutos no dia não conta (CLT, art. 58, § 1º). */
  tolerancia: boolean;
  /** Hora noturna de 52min30s (CLT, art. 73, § 1º). */
  horaReduzida: boolean;
  /** Adicional noturno também depois das 5h, quando a noite foi toda trabalhada (Súmula 60, II, do TST). */
  prorrogacao: boolean;
  /** Dia só com entrada e saída: desconta o intervalo mínimo ou considera que não houve. */
  semMarcaDeIntervalo: 'descontar' | 'nao_houve';
  /** Último dia do período de apuração. 31 usa o mês civil. */
  fechamento: number;
}

export const CRITERIOS_PADRAO: CriteriosPonto = {
  diaria: 480,
  semanal: 2640,
  ec141: true,
  repouso100: true,
  tolerancia: true,
  horaReduzida: true,
  prorrogacao: true,
  semMarcaDeIntervalo: 'descontar',
  fechamento: 31,
};

/** Totais em minutos. */
export interface TotaisPonto {
  trabalhado: number;
  extras: number;
  extras100: number;
  noturno: number;
  /** Tempo de intervalo não concedido. */
  intervalo: number;
  /** Tempo que faltou para 11 horas entre uma jornada e outra. */
  entreJornadas: number;
}

export interface DiaApurado extends TotaisPonto {
  data: string;
  marcas: number[];
  /** Falta marcação ou o número delas é ímpar: fica fora da conta. */
  incompleto: boolean;
}

export interface MesApurado extends TotaisPonto {
  ym: string;
  dias: number;
}

export interface ResultadoPonto {
  dias: DiaApurado[];
  meses: MesApurado[];
  total: TotaisPonto;
  incompletos: number;
}

const REFORMA = '2017-11-11';
const NOITE = [
  [-120, 300],
  [1320, 1740],
  [2760, 3180],
] as const;
const zero = (): TotaisPonto => ({ trabalhado: 0, extras: 0, extras100: 0, noturno: 0, intervalo: 0, entreJornadas: 0 });
const CHAVES = Object.keys(zero()) as Array<keyof TotaisPonto>;

const limiteSemanal = (iso: string, c: CriteriosPonto): number => {
  if (!c.semanal || !c.ec141) return c.semanal;
  return Math.min(c.semanal, iso >= '2027-12-16' ? 2400 : iso >= '2026-12-16' ? 2520 : c.semanal);
};

function competencia(iso: string, fechamento: number): string {
  if (fechamento >= 28 || +iso.slice(8) <= fechamento) return iso.slice(0, 7);
  const [a, m] = [+iso.slice(0, 4), +iso.slice(5, 7)];
  return m === 12 ? `${a + 1}-01` : `${a}-${pad(m + 1)}`;
}

export function apurarPonto(dias: DiaPonto[], c: CriteriosPonto): ResultadoPonto {
  const out: DiaApurado[] = [];
  let semana = -1;
  let acumulado = 0;
  let fimAnterior: number | null = null;
  for (const { data, marcas, falta } of [...dias].sort((a, b) => a.data.localeCompare(b.data) || a.marcas[0] - b.marcas[0])) {
    const dia: DiaApurado = { ...zero(), data, marcas, incompleto: !!falta || marcas.length % 2 === 1 };
    out.push(dia);
    if (!marcas.length) continue;
    const base = numeroDoDia(data) * 1440;
    if (fimAnterior !== null && !dia.incompleto) {
      const descanso = base + marcas[0] - fimAnterior;
      if (descanso > 0 && descanso < 660) dia.entreJornadas = 660 - descanso;
    }
    fimAnterior = dia.incompleto ? null : base + marcas[marcas.length - 1];
    if (dia.incompleto) continue;

    let real = 0;
    let maiorPausa = 0;
    const saida = marcas[marcas.length - 1];
    // Noite inteira: entrou até as 22h (ou antes da meia-noite do dia anterior) e passou das 5h.
    const noiteInteira = c.prorrogacao && marcas[0] <= 1320 && marcas[0] > 720 && saida > 1740;
    marcas.forEach((m, i) => {
      if (i % 2 === 0) {
        if (i > 0) maiorPausa = Math.max(maiorPausa, m - marcas[i - 1]);
        return;
      }
      const de = marcas[i - 1];
      real += m - de;
      for (const [a, b] of NOITE) dia.noturno += Math.max(0, Math.min(m, b) - Math.max(de, a));
      if (noiteInteira) dia.noturno += Math.max(0, m - Math.max(de, 1740));
    });

    const minimo = real > 360 ? 60 : real > 240 ? 15 : 0;
    if (marcas.length === 2 && c.semMarcaDeIntervalo === 'descontar') real -= minimo;
    else {
      const falta = minimo - maiorPausa;
      // Diferença de até 5 minutos é tolerada (TST, Tema 14 dos recursos repetitivos).
      if (falta > 5) dia.intervalo = data < REFORMA ? minimo : falta;
    }
    dia.trabalhado = real;
    const computado = real + (c.horaReduzida ? dia.noturno / 7 : 0);
    if (c.horaReduzida) dia.noturno = (dia.noturno * 8) / 7;

    const numeroSemana = Math.floor((numeroDoDia(data) + 3) / 7);
    if (numeroSemana !== semana) {
      semana = numeroSemana;
      acumulado = 0;
    }
    if (c.repouso100 && (semanaDe(data) === 0 || feriadoNacional(data))) {
      dia.extras100 = computado;
      continue;
    }
    const contado = c.tolerancia && Math.abs(computado - c.diaria) <= 10 ? c.diaria : computado;
    dia.extras = Math.max(0, contado - c.diaria);
    const normais = contado - dia.extras;
    const limite = limiteSemanal(data, c);
    if (limite) dia.extras += Math.max(0, Math.min(normais, acumulado + normais - limite));
    acumulado += normais;
    if (limite) acumulado = Math.min(acumulado, Math.max(limite, 0));
  }

  const meses = new Map<string, MesApurado>();
  const total = zero();
  for (const d of out) {
    const ym = competencia(d.data, c.fechamento);
    const mes = meses.get(ym) ?? { ...zero(), ym, dias: 0 };
    if (d.trabalhado > 0) mes.dias++;
    for (const k of CHAVES) {
      mes[k] += d[k];
      total[k] += d[k];
    }
    meses.set(ym, mes);
  }
  return {
    dias: out,
    meses: [...meses.values()].sort((a, b) => a.ym.localeCompare(b.ym)),
    total,
    incompletos: out.filter((d) => d.incompleto).length,
  };
}

/** Meses trabalhados dia sim, dia não, como na escala 12x36. */
export function mesesAlternados(dias: DiaPonto[]): string[] {
  const porMes = new Map<string, number[]>();
  for (const { data, marcas } of dias) if (marcas.length) porMes.set(data.slice(0, 7), [...(porMes.get(data.slice(0, 7)) ?? []), numeroDoDia(data)]);
  return [...porMes].filter(([, d]) => d.length >= 5 && d.slice(1).filter((n, i) => n - d[i] === 2).length >= (d.length - 1) * 0.8).map(([ym]) => ym);
}

/** Horas decimais, com duas casas. */
export const emHoras = (minutos: number): number => Math.round((minutos / 60) * 100) / 100;

/** 8h05 */
export const formatarMinutos = (minutos: number): string => {
  const m = Math.round(minutos);
  return `${Math.floor(m / 60)}h${pad(m % 60)}`;
};

/** 22:00, com aviso do dia seguinte. */
export const formatarMarca = (m: number): string => `${pad(Math.floor((m % 1440) / 60))}:${pad(m % 60)}${m >= 1440 ? ' (+1)' : ''}`;
