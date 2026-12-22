/**
 * Preenchimento do cálculo com IA a partir do PDF do processo.
 *
 * A IA só sugere dados de entrada (processo, partes, parcelas, critérios, multa e honorários).
 * Nenhum valor é calculado por ela: a conta continua no motor determinístico, e nada entra no
 * cálculo sem a conferência do usuário na tela de revisão.
 */
import type {
  AttorneyFee,
  CalculationState,
  FeeBase,
  InterestStartMode,
  Parcel,
  ParcelCategory,
  Party,
} from '../types/calculator';
import type { PdfPageText } from './importers';
import { PRESET_REGIMES, cloneRegime } from './presets';
import { parseDateToken, parseMoney, parsePercent } from '../utils/parse';

// ---------------------------------------------------------------------------
// Páginas: limpeza, seleção automática e montagem do texto (Markdown)
// ---------------------------------------------------------------------------

/** Rodapés e carimbos repetidos do PJe que só gastam tokens. */
const NOISE_LINE =
  /(assinado eletronicamente por|documento assinado digitalmente|n[úu]mero do documento:|https?:\/\/pje|https?:\/\/\S+\/consultadocumento|^\s*num\.\s*\d+\s*-\s*p[áa]g\.\s*\d+\s*$|este documento foi gerado pelo usu[áa]rio|c[óo]digo verificador|para conferir o original)/i;

export function cleanPageText(text: string): string {
  return text
    .split('\n')
    .filter((l) => !NOISE_LINE.test(l))
    .map((l) => l.replace(/[ \t]{3,}/g, '  ').trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

interface KeywordRule {
  re: RegExp;
  weight: number;
  label: string;
}

const PAGE_RULES: KeywordRule[] = [
  { re: /\bsenten[çc]a\b/i, weight: 1, label: 'sentença' },
  { re: /julgo\s+(parcialmente\s+)?procedente|julgo\s+improcedente/i, weight: 3, label: 'dispositivo' },
  { re: /\bcondeno\b|\bcondenar\b|\bcondena[çc][ãa]o\b/i, weight: 2, label: 'condenação' },
  { re: /\bac[óo]rd[ãa]o\b|\bementa\b/i, weight: 2, label: 'acórdão' },
  { re: /(dou|dar|nego|negar|deu|negou)\s+(parcial\s+)?provimento/i, weight: 2, label: 'acórdão' },
  { re: /tr[âa]nsit(o|ou)\s+em\s+julgado/i, weight: 3, label: 'trânsito em julgado' },
  { re: /cita[çc][ãa]o|citad[oa]\b/i, weight: 1, label: 'citação' },
  { re: /certid[ãa]o|aviso de recebimento|mandado/i, weight: 1, label: 'certidão' },
  { re: /planilha|demonstrativo d[eo] (d[ée]bito|c[áa]lculo)|mem[óo]ria de c[áa]lculo/i, weight: 3, label: 'cálculo' },
  { re: /corre[çc][ãa]o monet[áa]ria|atualiza[çc][ãa]o monet[áa]ria/i, weight: 2, label: 'correção' },
  { re: /juros\s+(de\s+)?mora|juros morat[óo]rios|taxa legal|\bselic\b|\bipca(-e)?\b|\binpc\b|\bigp-?m\b/i, weight: 2, label: 'juros/índice' },
  { re: /honor[áa]rios/i, weight: 2, label: 'honorários' },
  { re: /art(igo)?\.?\s*523/i, weight: 2, label: 'art. 523' },
  { re: /cumprimento de senten[çc]a|execu[çc][ãa]o de t[íi]tulo/i, weight: 2, label: 'execução' },
  { re: /valor da causa|d[áa]-se [àa] causa/i, weight: 2, label: 'valor da causa' },
  { re: /pagamento parcial|dep[óo]sito judicial|comprovante de pagamento/i, weight: 2, label: 'pagamento' },
];

export interface PageInfo extends PdfPageText {
  /** Número sequencial da página no conjunto enviado (1, 2, ...): é o que a IA cita */
  ref: number;
  clean: string;
  chars: number;
  score: number;
  tags: string[];
  /** Página sem camada de texto (digitalizada) */
  empty: boolean;
}

export function analyzePages(pages: PdfPageText[]): PageInfo[] {
  return pages.map((p, i) => {
    const clean = cleanPageText(p.text);
    let score = 0;
    const tags: string[] = [];
    for (const rule of PAGE_RULES) {
      if (rule.re.test(clean)) {
        score += rule.weight;
        if (!tags.includes(rule.label)) tags.push(rule.label);
      }
    }
    const money = (clean.match(/R\$\s*\d/g) || []).length;
    if (money >= 3) {
      score += 2;
      tags.push(`${money} valores em R$`);
    }
    return { ...p, ref: i + 1, clean, chars: clean.length, score, tags, empty: clean.replace(/\s/g, '').length < 20 };
  });
}

/**
 * Seleção automática: processos curtos vão inteiros; nos longos, as primeiras páginas (capa e
 * inicial) e as páginas com sinais de decisão, cálculo, citação, trânsito, honorários etc.
 */
export function autoSelectPages(pages: PageInfo[], smallLimit = 30): Set<number> {
  const withText = pages.filter((p) => !p.empty);
  if (withText.length <= smallLimit) return new Set(withText.map((p) => p.ref));
  const out = new Set<number>();
  for (const p of withText.slice(0, 3)) out.add(p.ref);
  for (const p of withText) if (p.score >= 4) out.add(p.ref);
  return out;
}

/** Oculta CPF, CNPJ, e-mails e telefones antes do envio. */
export function maskPersonalData(text: string): string {
  return text
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, '[CNPJ]')
    // CNPJ alfanumérico (IN RFB nº 2.229/2024)
    .replace(/\b[0-9A-Z]{2}\.[0-9A-Z]{3}\.[0-9A-Z]{3}\/[0-9A-Z]{4}-\d{2}\b/gi, '[CNPJ]')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[CPF]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[E-MAIL]')
    .replace(/\(\d{2}\)\s?9?\d{4}-?\d{4}\b|\b9\d{4}-\d{4}\b/g, '[TELEFONE]');
}

export function buildDocumentMarkdown(pages: PageInfo[], selected: Set<number>, mask = false): string {
  const parts: string[] = [];
  let lastFile = '';
  for (const p of pages) {
    if (!selected.has(p.ref) || p.empty) continue;
    if (p.fileName !== lastFile) {
      parts.push(`# Arquivo: ${p.fileName}`);
      lastFile = p.fileName;
    }
    parts.push(`## Página ${p.ref}\n\n${mask ? maskPersonalData(p.clean) : p.clean}`);
  }
  return parts.join('\n\n');
}

/** Estimativa grosseira de tokens (≈ 4 caracteres por token em português). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

// ---------------------------------------------------------------------------
// Formato da resposta da IA
// ---------------------------------------------------------------------------

export const AI_CATEGORIES: ParcelCategory[] = [
  'PRINCIPAL',
  'DANO_MORAL',
  'DANO_MATERIAL',
  'ALUGUEL_PENSAO',
  'CUSTAS_RESSARCIMENTO',
  'ABATIMENTO',
];

export const AI_INTEREST_STARTS: InterestStartMode[] = ['PARCEL_DATE', 'CITACAO', 'AJUIZAMENTO', 'TRANSITO', 'CUSTOM'];

export const AI_FEE_BASES: FeeBase[] = [
  'CONDENACAO_TOTAL',
  'CONDENACAO_LIQUIDA',
  'CONDENACAO_MAIS_CUSTAS',
  'CONDENACAO_MAIS_MULTAS',
  'APENAS_PRINCIPAL_CORRIGIDO',
  'VALOR_CAUSA',
];

/** Regimes que a IA pode escolher (os presets já testados do motor). */
export const AI_PRESET_IDS = PRESET_REGIMES.map((p) => p.id);

export interface AiSource {
  pagina: number | null;
  trecho: string | null;
}

export interface AiProcessFields {
  numero: string | null;
  juizo: string | null;
  fase: string | null;
  valorCausa: number | null;
  dataValorCausa: string | null;
  dataAjuizamento: string | null;
  dataCitacao: string | null;
  dataSentenca: string | null;
  dataTransito: string | null;
}

export type AiProcessKey = keyof AiProcessFields;

export interface AiParty extends AiSource {
  nome: string;
  documento: string | null;
  polo: 'EXEQUENTE' | 'EXECUTADO';
}

export interface AiParcel extends AiSource {
  descricao: string;
  data: string;
  valor: number;
  categoria: ParcelCategory;
  termoInicialJuros: InterestStartMode | null;
  dataInicialJuros: string | null;
}

export interface AiRegime extends AiSource {
  presetId: string;
  justificativa: string | null;
}

export interface AiFine523 extends AiSource {
  aplicar: boolean;
  percentual: number;
  justificativa: string | null;
}

export interface AiFee extends AiSource {
  descricao: string | null;
  modo: 'PERCENTAGE' | 'FIXED';
  valor: number;
  base: FeeBase;
}

export interface AiFazenda extends AiSource {
  aplicavel: boolean;
  natureza: 'REMUNERATORIA' | 'INDENIZATORIA';
  alimentar: boolean;
}

export interface AiExtraction {
  processo: AiProcessFields;
  fontesProcesso: Partial<Record<AiProcessKey, AiSource>>;
  partes: AiParty[];
  parcelas: AiParcel[];
  regime: AiRegime | null;
  multa523: AiFine523 | null;
  honorarios: AiFee[];
  fazendaPublica: AiFazenda | null;
  alertas: string[];
}

export const AI_PROCESS_LABELS: Record<AiProcessKey, string> = {
  numero: 'Número do processo',
  juizo: 'Juízo / vara',
  fase: 'Fase processual',
  valorCausa: 'Valor da causa',
  dataValorCausa: 'Data do valor da causa',
  dataAjuizamento: 'Ajuizamento',
  dataCitacao: 'Citação',
  dataSentenca: 'Sentença',
  dataTransito: 'Trânsito em julgado',
};

const PROCESS_KEYS = Object.keys(AI_PROCESS_LABELS) as AiProcessKey[];
const DATE_KEYS: AiProcessKey[] = ['dataValorCausa', 'dataAjuizamento', 'dataCitacao', 'dataSentenca', 'dataTransito'];

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------

const RESPONSE_TEMPLATE = `{
  "processo": {
    "numero": "0000000-00.0000.0.00.0000 ou null",
    "juizo": "vara / juízo ou null",
    "fase": "ex.: Cumprimento de Sentença, ou null",
    "valorCausa": 12345.67,
    "dataValorCausa": "AAAA-MM-DD ou null",
    "dataAjuizamento": "AAAA-MM-DD ou null",
    "dataCitacao": "AAAA-MM-DD ou null",
    "dataSentenca": "AAAA-MM-DD ou null",
    "dataTransito": "AAAA-MM-DD ou null"
  },
  "fontesProcesso": {
    "dataCitacao": { "pagina": 12, "trecho": "citação literal curta do documento" }
  },
  "partes": [
    { "nome": "...", "documento": "CPF/CNPJ ou null", "polo": "EXEQUENTE | EXECUTADO", "pagina": 1, "trecho": "..." }
  ],
  "parcelas": [
    {
      "descricao": "...",
      "data": "AAAA-MM-DD",
      "valor": 1000.00,
      "categoria": "PRINCIPAL | DANO_MORAL | DANO_MATERIAL | ALUGUEL_PENSAO | CUSTAS_RESSARCIMENTO | ABATIMENTO",
      "termoInicialJuros": "PARCEL_DATE | CITACAO | AJUIZAMENTO | TRANSITO | CUSTOM | null",
      "dataInicialJuros": "AAAA-MM-DD (só se CUSTOM) ou null",
      "pagina": 30,
      "trecho": "..."
    }
  ],
  "regime": { "presetId": "um dos ids da lista", "justificativa": "...", "pagina": 25, "trecho": "..." },
  "multa523": { "aplicar": true, "percentual": 10, "justificativa": "...", "pagina": 40, "trecho": "..." },
  "honorarios": [
    { "descricao": "...", "modo": "PERCENTAGE | FIXED", "valor": 10, "base": "CONDENACAO_TOTAL | CONDENACAO_LIQUIDA | CONDENACAO_MAIS_CUSTAS | CONDENACAO_MAIS_MULTAS | APENAS_PRINCIPAL_CORRIGIDO | VALOR_CAUSA", "pagina": 25, "trecho": "..." }
  ],
  "fazendaPublica": { "aplicavel": false, "natureza": "REMUNERATORIA | INDENIZATORIA", "alimentar": false, "pagina": null, "trecho": null },
  "alertas": ["dúvidas, divergências ou dados não encontrados"]
}`;

export interface PromptOptions {
  /** true: o PDF será anexado no chat e o texto não vai no prompt */
  pdfAttached?: boolean;
}

export function buildPrompt(documentMarkdown: string, opts: PromptOptions = {}): string {
  const presets = PRESET_REGIMES.map((p) => `- ${p.id}: ${p.name}. ${p.description}`).join('\n');
  const source = opts.pdfAttached
    ? 'O documento é o PDF anexado a esta mensagem. Use como "pagina" o número da página do PDF.'
    : 'O documento está abaixo, entre as marcas <documento> e </documento>, dividido em "## Página N". Use esse N como "pagina".';

  return `Você é assistente de cálculos judiciais brasileiros (liquidação e cumprimento de sentença). Leia as peças do processo e extraia os DADOS DE ENTRADA de uma calculadora de atualização de créditos.

${source}

REGRAS
1. Não calcule nada: não atualize valores, não some juros, não aplique índices. Extraia somente os dados.
2. Não invente. Se um dado não constar do documento, use null (ou lista vazia) e registre em "alertas".
3. Datas no formato AAAA-MM-DD. Valores numéricos com ponto decimal e sem separador de milhar (ex.: 2179.98).
4. Parcelas: valores NOMINAIS (originais, na data de cada uma), nunca os atualizados. Se houver planilha de cálculo, use os valores originais de cada linha. Se a condenação for valor único (ex.: dano moral), lance uma parcela com a data do evento ou do arbitramento, conforme a decisão.
5. Pagamentos parciais, depósitos e valores levantados: categoria ABATIMENTO, com o valor positivo.
6. Custas e despesas a ressarcir: CUSTAS_RESSARCIMENTO.
7. termoInicialJuros: o marco inicial dos juros fixado na decisão para aquela parcela (PARCEL_DATE = desde cada vencimento/evento; CITACAO; AJUIZAMENTO; TRANSITO; CUSTOM com dataInicialJuros). null se a decisão não disser.
8. regime: escolha o presetId da lista abaixo que corresponda aos critérios de correção e juros da decisão (sentença/acórdão), ou null se nenhum corresponder; explique na justificativa e registre a divergência em "alertas".
9. Prevalece o que foi decidido por último (acórdão sobre sentença; decisão de cumprimento sobre a inicial). Aponte divergências em "alertas".
10. Para cada dado, informe "pagina" e um "trecho" literal curto (até 200 caracteres) que o comprove. Em "fontesProcesso", faça o mesmo para cada campo de "processo" preenchido.
11. multa523: só "aplicar": true se houver intimação para pagamento sem pagamento voluntário no prazo, ou determinação expressa da multa.
12. fazendaPublica: "aplicavel": true se o devedor for ente público (União, Estado, Município, autarquia, fundação pública).
13. Responda APENAS com o JSON, sem texto antes ou depois e sem blocos de código.

REGIMES DISPONÍVEIS (presetId)
${presets}

FORMATO DA RESPOSTA
${RESPONSE_TEMPLATE}${opts.pdfAttached ? '' : `

<documento>
${documentMarkdown}
</documento>`}`;
}

/** Esquema para saída estruturada (Gemini, formato OpenAPI). */
export function geminiResponseSchema(): Record<string, unknown> {
  const str = { type: 'STRING', nullable: true };
  const num = { type: 'NUMBER', nullable: true };
  const page = { type: 'INTEGER', nullable: true };
  const source = { pagina: page, trecho: str };
  const sourceObj = { type: 'OBJECT', nullable: true, properties: source };
  return {
    type: 'OBJECT',
    properties: {
      processo: {
        type: 'OBJECT',
        properties: {
          numero: str,
          juizo: str,
          fase: str,
          valorCausa: num,
          dataValorCausa: str,
          dataAjuizamento: str,
          dataCitacao: str,
          dataSentenca: str,
          dataTransito: str,
        },
      },
      fontesProcesso: {
        type: 'OBJECT',
        properties: Object.fromEntries(PROCESS_KEYS.map((k) => [k, sourceObj])),
      },
      partes: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: { nome: { type: 'STRING' }, documento: str, polo: { type: 'STRING', enum: ['EXEQUENTE', 'EXECUTADO'] }, ...source },
          required: ['nome', 'polo'],
        },
      },
      parcelas: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            descricao: { type: 'STRING' },
            data: { type: 'STRING' },
            valor: { type: 'NUMBER' },
            categoria: { type: 'STRING', enum: AI_CATEGORIES },
            termoInicialJuros: { type: 'STRING', nullable: true, enum: AI_INTEREST_STARTS },
            dataInicialJuros: str,
            ...source,
          },
          required: ['descricao', 'data', 'valor', 'categoria'],
        },
      },
      regime: {
        type: 'OBJECT',
        nullable: true,
        properties: { presetId: { type: 'STRING', enum: AI_PRESET_IDS }, justificativa: str, ...source },
        required: ['presetId'],
      },
      multa523: {
        type: 'OBJECT',
        nullable: true,
        properties: { aplicar: { type: 'BOOLEAN' }, percentual: { type: 'NUMBER' }, justificativa: str, ...source },
        required: ['aplicar'],
      },
      honorarios: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            descricao: str,
            modo: { type: 'STRING', enum: ['PERCENTAGE', 'FIXED'] },
            valor: { type: 'NUMBER' },
            base: { type: 'STRING', enum: AI_FEE_BASES },
            ...source,
          },
          required: ['modo', 'valor'],
        },
      },
      fazendaPublica: {
        type: 'OBJECT',
        nullable: true,
        properties: {
          aplicavel: { type: 'BOOLEAN' },
          natureza: { type: 'STRING', enum: ['REMUNERATORIA', 'INDENIZATORIA'] },
          alimentar: { type: 'BOOLEAN' },
          ...source,
        },
        required: ['aplicavel'],
      },
      alertas: { type: 'ARRAY', items: { type: 'STRING' } },
    },
    required: ['processo', 'partes', 'parcelas', 'honorarios', 'alertas'],
  };
}

// ---------------------------------------------------------------------------
// Leitura da resposta
// ---------------------------------------------------------------------------

/** Isola o objeto JSON da resposta (tolera blocos ```json, texto antes/depois e vírgulas sobrando). */
export function extractJsonObject(text: string): unknown {
  let s = text.trim().replace(/^﻿/, '');
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('A resposta não contém um objeto JSON.');
  const body = s.slice(start, end + 1);
  try {
    return JSON.parse(body);
  } catch {
    try {
      return JSON.parse(body.replace(/,\s*([}\]])/g, '$1'));
    } catch (e: any) {
      throw new Error(`O JSON da resposta está malformado (${e.message}). Peça à IA para responder só com o JSON.`);
    }
  }
}

function asText(v: unknown, max = 400): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s || /^(null|n\/a|não (consta|informado)|-)$/i.test(s)) return null;
  return s.slice(0, max);
}

function asDate(v: unknown): string | null {
  const s = asText(v, 40);
  return s ? parseDateToken(s) : null;
}

function asNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = asText(v, 60);
  return s === null ? null : parseMoney(s);
}

function asPercent(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = asText(v, 30);
  return s === null ? null : parsePercent(s);
}

function asEnum<T extends string>(v: unknown, allowed: readonly T[]): T | null {
  const s = asText(v, 60);
  if (!s) return null;
  const up = s.toUpperCase().replace(/[\s-]+/g, '_') as T;
  return allowed.includes(up) ? up : null;
}

function asSource(o: any): AiSource {
  const page = Number(o?.pagina);
  return {
    pagina: Number.isInteger(page) && page > 0 ? page : null,
    trecho: asText(o?.trecho, 300),
  };
}

const arr = (v: unknown): any[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

/**
 * Converte a resposta da IA (texto) em dados tipados e validados. Itens sem o mínimo necessário
 * (parcela sem data ou valor, por exemplo) são descartados com aviso.
 */
export function parseAiResponse(text: string): { data: AiExtraction; warnings: string[] } {
  const raw = extractJsonObject(text) as any;
  if (!raw || typeof raw !== 'object') throw new Error('Resposta da IA vazia.');
  const warnings: string[] = [];

  const p = raw.processo && typeof raw.processo === 'object' ? raw.processo : {};
  const processo: AiProcessFields = {
    numero: asText(p.numero, 60),
    juizo: asText(p.juizo, 200),
    fase: asText(p.fase, 80),
    valorCausa: asNumber(p.valorCausa),
    dataValorCausa: null,
    dataAjuizamento: null,
    dataCitacao: null,
    dataSentenca: null,
    dataTransito: null,
  };
  for (const k of DATE_KEYS) {
    (processo as any)[k] = asDate(p[k]);
    if (p[k] && !(processo as any)[k]) warnings.push(`${AI_PROCESS_LABELS[k]}: data ilegível ("${String(p[k]).slice(0, 30)}").`);
  }
  if (processo.valorCausa !== null && processo.valorCausa <= 0) processo.valorCausa = null;

  const fontesProcesso: AiExtraction['fontesProcesso'] = {};
  const fp = raw.fontesProcesso && typeof raw.fontesProcesso === 'object' ? raw.fontesProcesso : {};
  for (const k of PROCESS_KEYS) if (fp[k]) fontesProcesso[k] = asSource(fp[k]);

  const partes: AiParty[] = [];
  for (const o of arr(raw.partes)) {
    const nome = asText(o.nome, 200);
    if (!nome) continue;
    partes.push({
      nome,
      documento: asText(o.documento, 30),
      polo: asEnum(o.polo, ['EXEQUENTE', 'EXECUTADO'] as const) ?? (/execut|r[ée]u|devedor|requerid/i.test(String(o.polo)) ? 'EXECUTADO' : 'EXEQUENTE'),
      ...asSource(o),
    });
  }

  const parcelas: AiParcel[] = [];
  arr(raw.parcelas).forEach((o, i) => {
    const data = asDate(o.data);
    const valor = asNumber(o.valor);
    if (!data || valor === null || valor === 0) {
      warnings.push(`Parcela ${i + 1} descartada: ${!data ? 'sem data válida' : 'sem valor'} (${asText(o.descricao, 60) || 's/ descrição'}).`);
      return;
    }
    const categoria = asEnum(o.categoria, AI_CATEGORIES) ?? (valor < 0 ? 'ABATIMENTO' : 'PRINCIPAL');
    const termo = asEnum(o.termoInicialJuros, AI_INTEREST_STARTS);
    const dataJuros = asDate(o.dataInicialJuros);
    parcelas.push({
      descricao: asText(o.descricao, 160) || 'Parcela',
      data,
      valor: Math.abs(valor),
      categoria,
      termoInicialJuros: termo === 'CUSTOM' && !dataJuros ? null : termo,
      dataInicialJuros: termo === 'CUSTOM' ? dataJuros : null,
      ...asSource(o),
    });
  });

  let regime: AiRegime | null = null;
  if (raw.regime && typeof raw.regime === 'object') {
    const id = asText(raw.regime.presetId, 80);
    if (id && AI_PRESET_IDS.includes(id)) {
      regime = { presetId: id, justificativa: asText(raw.regime.justificativa, 600), ...asSource(raw.regime) };
    } else if (id) {
      warnings.push(`Regime sugerido não reconhecido ("${id}"): escolha os critérios manualmente na aba 2.`);
    }
  }

  let multa523: AiFine523 | null = null;
  if (raw.multa523 && typeof raw.multa523 === 'object') {
    const m = raw.multa523;
    const aplicar = m.aplicar === true || /^(true|sim)$/i.test(String(m.aplicar));
    multa523 = {
      aplicar,
      percentual: asPercent(m.percentual) || 10,
      justificativa: asText(m.justificativa, 600),
      ...asSource(m),
    };
  }

  const honorarios: AiFee[] = [];
  for (const o of arr(raw.honorarios)) {
    const modo = asEnum(o.modo, ['PERCENTAGE', 'FIXED'] as const) ?? 'PERCENTAGE';
    const valor = modo === 'PERCENTAGE' ? asPercent(o.valor) : asNumber(o.valor);
    if (valor === null || valor <= 0) continue;
    honorarios.push({
      descricao: asText(o.descricao, 160),
      modo,
      valor,
      base: asEnum(o.base, AI_FEE_BASES) ?? 'CONDENACAO_TOTAL',
      ...asSource(o),
    });
  }

  let fazendaPublica: AiFazenda | null = null;
  if (raw.fazendaPublica && typeof raw.fazendaPublica === 'object') {
    const f = raw.fazendaPublica;
    fazendaPublica = {
      aplicavel: f.aplicavel === true || /^(true|sim)$/i.test(String(f.aplicavel)),
      natureza: asEnum(f.natureza, ['REMUNERATORIA', 'INDENIZATORIA'] as const) ?? 'REMUNERATORIA',
      alimentar: f.alimentar === true || /^(true|sim)$/i.test(String(f.alimentar)),
      ...asSource(f),
    };
  }

  const alertas = (Array.isArray(raw.alertas) ? raw.alertas : [])
    .map((a: unknown) => asText(a, 500))
    .filter((a: string | null): a is string => !!a);

  return {
    data: { processo, fontesProcesso, partes, parcelas, regime, multa523, honorarios, fazendaPublica, alertas },
    warnings,
  };
}

// ---------------------------------------------------------------------------
// Seleção da revisão e aplicação ao cálculo
// ---------------------------------------------------------------------------

/**
 * Itens marcados na revisão. Chaves: "processo.<campo>", "parte.<i>", "parcela.<i>", "regime",
 * "multa523", "honorario.<i>", "fazenda".
 */
export type AiSelection = Record<string, boolean>;

export function defaultSelection(ex: AiExtraction): AiSelection {
  const sel: AiSelection = {};
  for (const k of PROCESS_KEYS) if (ex.processo[k] !== null) sel[`processo.${k}`] = true;
  ex.partes.forEach((_, i) => (sel[`parte.${i}`] = true));
  ex.parcelas.forEach((_, i) => (sel[`parcela.${i}`] = true));
  if (ex.regime) sel.regime = true;
  if (ex.multa523) sel.multa523 = true;
  ex.honorarios.forEach((_, i) => (sel[`honorario.${i}`] = true));
  if (ex.fazendaPublica?.aplicavel) sel.fazenda = true;
  return sel;
}

/** Avisos locais sobre a coerência do que a IA trouxe (além dos alertas dela). */
export function reviewWarnings(ex: AiExtraction, baseDate: string): string[] {
  const out: string[] = [];
  const p = ex.processo;
  if (p.dataCitacao && p.dataAjuizamento && p.dataCitacao < p.dataAjuizamento) {
    out.push('A citação informada é anterior ao ajuizamento: confira as datas.');
  }
  if (p.dataTransito && p.dataSentenca && p.dataTransito < p.dataSentenca) {
    out.push('O trânsito em julgado informado é anterior à sentença: confira as datas.');
  }
  const late = ex.parcelas.filter((x) => baseDate && x.data > baseDate);
  if (late.length) out.push(`${late.length} parcela(s) com data posterior à data-base do cálculo.`);
  if (ex.parcelas.some((x) => x.termoInicialJuros === 'CITACAO') && !p.dataCitacao) {
    out.push('Há parcelas com juros desde a citação, mas a data da citação não foi encontrada.');
  }
  if (ex.parcelas.some((x) => x.termoInicialJuros === 'TRANSITO') && !p.dataTransito) {
    out.push('Há parcelas com juros desde o trânsito em julgado, mas a data do trânsito não foi encontrada.');
  }
  const noSource = ex.parcelas.filter((x) => x.pagina === null).length;
  if (noSource) out.push(`${noSource} parcela(s) sem indicação da página de origem.`);
  if (ex.parcelas.length === 0) out.push('Nenhuma parcela foi identificada: lance-as na aba 3.');
  return out;
}

const PROCESS_TO_CASE: Record<AiProcessKey, keyof CalculationState['caseInfo']> = {
  numero: 'processNumber',
  juizo: 'court',
  fase: 'phase',
  valorCausa: 'caseValue',
  dataValorCausa: 'caseValueDate',
  dataAjuizamento: 'filingDate',
  dataCitacao: 'citationDate',
  dataSentenca: 'judgmentDate',
  dataTransito: 'finalityDate',
};

const uid = (prefix: string, i = 0) => `${prefix}-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;

export const FEE_BASE_LABELS: Record<FeeBase, string> = {
  CONDENACAO_TOTAL: 'sobre a condenação total',
  CONDENACAO_LIQUIDA: 'sobre a condenação líquida',
  CONDENACAO_MAIS_CUSTAS: 'sobre a condenação + custas',
  CONDENACAO_MAIS_MULTAS: 'sobre a condenação + multas',
  APENAS_PRINCIPAL_CORRIGIDO: 'sobre o principal corrigido',
  VALOR_CAUSA: 'sobre o valor da causa',
};

/**
 * Aplica os itens marcados ao cálculo.
 *  - mode 'NEW': o cálculo recebido é tratado como em branco; parcelas, honorários e o regime
 *    padrão são substituídos pelos sugeridos.
 *  - mode 'MERGE': acrescenta parcelas, partes e honorários aos existentes e só preenche
 *    os dados do processo marcados.
 */
export function applyExtraction(
  state: CalculationState,
  ex: AiExtraction,
  sel: AiSelection,
  mode: 'NEW' | 'MERGE'
): CalculationState {
  const next: CalculationState = JSON.parse(JSON.stringify(state));
  const on = (k: string) => sel[k] === true;

  // Processo
  for (const k of PROCESS_KEYS) {
    const v = ex.processo[k];
    if (v === null || !on(`processo.${k}`)) continue;
    (next.caseInfo as any)[PROCESS_TO_CASE[k]] = v;
  }
  if (on('processo.valorCausa') && ex.processo.valorCausa && !next.caseInfo.caseValueDate && next.caseInfo.filingDate) {
    next.caseInfo.caseValueDate = next.caseInfo.filingDate;
  }
  if (on('processo.numero') && ex.processo.numero && (mode === 'NEW' || /^Novo Cálculo/i.test(next.title))) {
    next.title = `Cálculo – ${ex.processo.numero}`;
  }

  // Partes: substitui as linhas em branco e não repete nomes já presentes
  const newParties: Party[] = ex.partes
    .filter((_, i) => on(`parte.${i}`))
    .map((p, i) => ({ id: uid('party', i), name: p.nome, document: p.documento || '', role: p.polo }));
  if (newParties.length) {
    const kept = next.caseInfo.parties.filter((p) => p.name.trim() || p.document.trim());
    const names = new Set(kept.map((p) => p.name.trim().toLowerCase()));
    next.caseInfo.parties = [...kept, ...newParties.filter((p) => !names.has(p.name.trim().toLowerCase()))];
  }

  // Regime padrão
  if (on('regime') && ex.regime) {
    const preset = PRESET_REGIMES.find((p) => p.id === ex.regime!.presetId);
    if (preset) {
      const existing = next.regimes.find((r) => r.name === preset.name);
      if (existing) {
        next.defaultRegimeId = existing.id;
      } else {
        const regime = cloneRegime(preset);
        if (mode === 'NEW') {
          // Troca o regime cível inicial pelo sugerido; o de custas (INPC) continua
          const oldDefault = next.defaultRegimeId;
          next.regimes = [regime, ...next.regimes.filter((r) => r.id !== oldDefault)];
        } else {
          next.regimes = [...next.regimes, regime];
        }
        next.defaultRegimeId = regime.id;
      }
    }
  }

  // Parcelas
  const custasRegime =
    next.regimes.find((r) => r.id === 'reg-custas-inpc') ||
    next.regimes.find((r) => /^Apenas Correção Monetária/i.test(r.name));
  const newParcels: Parcel[] = ex.parcelas
    .map((p, i) => ({ p, i }))
    .filter(({ i }) => on(`parcela.${i}`))
    .map(({ p, i }) => {
      const parcel: Parcel = {
        id: uid('p', i),
        description: p.descricao,
        category: p.categoria,
        date: p.data,
        amount: Math.abs(p.valor),
        regimeId:
          p.categoria === 'CUSTAS_RESSARCIMENTO' && custasRegime ? custasRegime.id : next.defaultRegimeId,
      };
      if (p.termoInicialJuros) {
        parcel.interestStartOverride = p.termoInicialJuros;
        if (p.termoInicialJuros === 'CUSTOM' && p.dataInicialJuros) parcel.customInterestDate = p.dataInicialJuros;
      }
      return parcel;
    });
  if (mode === 'NEW') next.parcels = newParcels;
  else next.parcels = [...next.parcels, ...newParcels];

  // Multa do art. 523
  if (on('multa523') && ex.multa523) {
    const idx = next.fines.findIndex((f) => f.type === 'ART_523_CPC');
    const rate = ex.multa523.percentual || 10;
    if (idx >= 0) {
      next.fines[idx] = { ...next.fines[idx], enabled: ex.multa523.aplicar, rateOrAmount: rate };
    } else if (ex.multa523.aplicar) {
      next.fines.push({
        id: uid('fine'),
        name: `Multa do art. 523, § 1º, do CPC (${rate}%)`,
        type: 'ART_523_CPC',
        enabled: true,
        rateOrAmount: rate,
        base: 'CONDENACAO_LIQUIDA',
      });
    }
  }

  // Honorários
  const newFees: AttorneyFee[] = ex.honorarios
    .map((f, i) => ({ f, i }))
    .filter(({ i }) => on(`honorario.${i}`))
    .map(({ f, i }) => ({
      id: uid('fee', i),
      name:
        f.descricao ||
        (f.modo === 'PERCENTAGE' ? `Honorários sucumbenciais (${f.valor}%)` : 'Honorários sucumbenciais (valor fixo)'),
      enabled: true,
      mode: f.modo,
      rateOrAmount: f.valor,
      base: f.base,
      splits: [{ id: uid('sp', i), partyName: 'Executado', role: 'EXECUTADO' as const, sharePercent: 100 }],
    }));
  if (newFees.length) next.fees = mode === 'NEW' ? newFees : [...next.fees, ...newFees];

  // Fazenda Pública
  if (on('fazenda') && ex.fazendaPublica?.aplicavel) {
    next.fazendaPublica = {
      ...next.fazendaPublica,
      enabled: true,
      naturezaVerba: ex.fazendaPublica.natureza,
      alimentar: ex.fazendaPublica.alimentar,
    };
  }

  next.updatedAt = new Date().toISOString();
  return next;
}
