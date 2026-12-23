import { describe, expect, it } from 'vitest';
import {
  analyzePages,
  applyExtraction,
  autoSelectPages,
  buildDocumentMarkdown,
  buildPrompt,
  cleanPageText,
  defaultSelection,
  extractJsonObject,
  maskPersonalData,
  geminiResponseSchema,
  inferDevedor,
  parseAiResponse,
  resolveRegime,
  reviewWarnings,
} from './aiExtraction';
import { createInitialState } from './state';
import { runCalculation } from './calculator';
import { PRESET_REGIMES } from './presets';

const SAMPLE_RESPONSE = {
  processo: {
    numero: '0201234-56.2023.8.06.0001',
    juizo: '3ª Vara Cível da Comarca de Fortaleza',
    fase: 'Cumprimento de Sentença',
    valorCausa: '15.000,00',
    dataValorCausa: null,
    dataAjuizamento: '2023-03-10',
    dataCitacao: '05/05/2023',
    dataSentenca: '2024-02-20',
    dataTransito: '2024-04-02',
  },
  fontesProcesso: { dataCitacao: { pagina: 12, trecho: 'Certifico que citei o réu em 05/05/2023' } },
  partes: [
    { nome: 'Maria da Silva', documento: '123.456.789-00', polo: 'EXEQUENTE', pagina: 1, trecho: 'MARIA DA SILVA' },
    { nome: 'Banco X S.A.', documento: null, polo: 'executado', pagina: 1, trecho: 'em face de BANCO X' },
    { nome: '', polo: 'EXEQUENTE' },
  ],
  parcelas: [
    {
      descricao: 'Dano moral',
      data: '2024-02-20',
      valor: 10000,
      categoria: 'DANO_MORAL',
      termoInicialJuros: 'CITACAO',
      dataInicialJuros: null,
      pagina: 30,
      trecho: 'condeno o réu ao pagamento de R$ 10.000,00',
    },
    {
      descricao: 'Restituição de tarifa',
      data: '2022-11-15',
      valor: '1.234,56',
      categoria: 'DANO_MATERIAL',
      termoInicialJuros: 'PARCEL_DATE',
      pagina: 30,
      trecho: 'restituição das tarifas',
    },
    { descricao: 'Custas iniciais', data: '2023-03-10', valor: 350.5, categoria: 'CUSTAS_RESSARCIMENTO', pagina: 5 },
    { descricao: 'Depósito judicial', data: '2024-06-01', valor: -2000, categoria: 'xyz', pagina: 50 },
    { descricao: 'Sem data', data: 'ontem', valor: 100 },
  ],
  regime: { presetId: 'preset-civel-tema1368', justificativa: 'Sentença fixou SELIC e depois a Lei 14.905', pagina: 31 },
  multa523: { aplicar: true, percentual: 10, justificativa: 'Intimado e não pagou', pagina: 45 },
  honorarios: [
    { descricao: 'Sucumbenciais', modo: 'PERCENTAGE', valor: '15%', base: 'CONDENACAO_TOTAL', pagina: 31 },
    { modo: 'PERCENTAGE', valor: 0 },
  ],
  fazendaPublica: { aplicavel: false, natureza: 'INDENIZATORIA', alimentar: false },
  alertas: ['A data do evento danoso não está clara.'],
};

describe('preenchimento com IA – leitura da resposta', () => {
  it('extrai o JSON mesmo com bloco de código e texto em volta', () => {
    const text = 'Segue o resultado:\n```json\n{"a": 1, "b": [1,2,],}\n```\nQualquer dúvida…';
    expect(extractJsonObject(text)).toEqual({ a: 1, b: [1, 2] });
  });

  it('recusa resposta sem JSON', () => {
    expect(() => extractJsonObject('Não encontrei dados.')).toThrow(/JSON/);
  });

  it('normaliza datas, valores, enums e descarta itens incompletos', () => {
    const { data, warnings } = parseAiResponse(JSON.stringify(SAMPLE_RESPONSE));
    expect(data.processo.valorCausa).toBe(15000);
    expect(data.processo.dataCitacao).toBe('2023-05-05');
    expect(data.fontesProcesso.dataCitacao?.pagina).toBe(12);
    expect(data.partes).toHaveLength(2);
    expect(data.partes[1].polo).toBe('EXECUTADO');
    expect(data.parcelas).toHaveLength(4);
    expect(data.parcelas[1].valor).toBeCloseTo(1234.56, 2);
    // Valor negativo sem categoria válida vira abatimento positivo
    expect(data.parcelas[3]).toMatchObject({ categoria: 'ABATIMENTO', valor: 2000 });
    expect(warnings.some((w) => /Parcela 5 descartada/.test(w))).toBe(true);
    expect(data.honorarios).toHaveLength(1);
    expect(data.honorarios[0].valor).toBe(15);
    expect(data.regime?.presetId).toBe('preset-civel-tema1368');
    expect(data.alertas).toHaveLength(1);
  });

  it('avisa quando o regime sugerido não existe', () => {
    const { data, warnings } = parseAiResponse(JSON.stringify({ ...SAMPLE_RESPONSE, regime: { presetId: 'inventado' } }));
    expect(data.regime).toBeNull();
    expect(warnings.some((w) => /não reconhecido/.test(w))).toBe(true);
  });
});

describe('preenchimento com IA – aplicação ao cálculo', () => {
  const { data } = parseAiResponse(JSON.stringify(SAMPLE_RESPONSE));

  it('novo cálculo: aplica processo, partes, regime, parcelas, multa e honorários', () => {
    const base = createInitialState();
    const next = applyExtraction(base, data, defaultSelection(data), 'NEW');
    expect(next.caseInfo.processNumber).toBe('0201234-56.2023.8.06.0001');
    expect(next.caseInfo.citationDate).toBe('2023-05-05');
    expect(next.caseInfo.caseValue).toBe(15000);
    expect(next.caseInfo.caseValueDate).toBe('2023-03-10');
    expect(next.title).toContain('0201234-56');
    // Linhas em branco das partes dão lugar às extraídas
    expect(next.caseInfo.parties.map((p) => p.name)).toEqual(['Maria da Silva', 'Banco X S.A.']);
    const preset = PRESET_REGIMES.find((p) => p.id === 'preset-civel-tema1368')!;
    expect(next.regimes.find((r) => r.id === next.defaultRegimeId)?.name).toBe(preset.name);
    expect(next.parcels).toHaveLength(4);
    expect(next.parcels[0].interestStartOverride).toBe('CITACAO');
    // Custas vão para o regime de correção pura
    expect(next.parcels[2].regimeId).toBe('reg-custas-inpc');
    expect(next.parcels[3].category).toBe('ABATIMENTO');
    expect(next.fines.find((f) => f.type === 'ART_523_CPC')?.enabled).toBe(true);
    expect(next.fees).toHaveLength(1);
    expect(next.fees[0].rateOrAmount).toBe(15);
    // O estado de origem não é alterado
    expect(base.parcels).toHaveLength(0);
  });

  it('só aplica os itens marcados', () => {
    const sel = defaultSelection(data);
    sel['parcela.1'] = false;
    sel['processo.dataCitacao'] = false;
    sel.multa523 = false;
    const next = applyExtraction(createInitialState(), data, sel, 'NEW');
    expect(next.parcels).toHaveLength(3);
    expect(next.caseInfo.citationDate).toBe('');
    expect(next.fines.find((f) => f.type === 'ART_523_CPC')?.enabled).toBe(false);
  });

  it('acrescentar: mantém parcelas, honorários e regimes existentes', () => {
    const base = createInitialState();
    base.parcels = [
      { id: 'x', description: 'Existente', category: 'PRINCIPAL', date: '2022-01-10', amount: 500, regimeId: base.defaultRegimeId },
    ];
    const next = applyExtraction(base, data, defaultSelection(data), 'MERGE');
    expect(next.parcels).toHaveLength(5);
    expect(next.parcels[0].id).toBe('x');
    expect(next.fees).toHaveLength(2);
    expect(next.regimes.length).toBe(base.regimes.length);
  });

  it('o cálculo resultante roda no motor sem erros', () => {
    const next = applyExtraction(createInitialState(), data, defaultSelection(data), 'NEW');
    const result = runCalculation(next, null);
    expect(result.parcelResults).toHaveLength(4);
  });

  it('aponta incoerências para revisão', () => {
    const bad = parseAiResponse(
      JSON.stringify({
        processo: { dataAjuizamento: '2023-05-01', dataCitacao: '2023-01-01' },
        parcelas: [{ descricao: 'x', data: '2030-01-01', valor: 10, categoria: 'PRINCIPAL', termoInicialJuros: 'TRANSITO' }],
      })
    ).data;
    const w = reviewWarnings(bad, '2026-12-14');
    expect(w.some((x) => /citação informada é anterior/.test(x))).toBe(true);
    expect(w.some((x) => /posterior à data-base/.test(x))).toBe(true);
    expect(w.some((x) => /trânsito em julgado, mas a data/.test(x))).toBe(true);
  });
});

describe('preenchimento com IA – Fazenda Pública', () => {
  const read = (fazendaPublica: object | null, extra: object = {}) =>
    parseAiResponse(JSON.stringify({ ...SAMPLE_RESPONSE, regime: null, fazendaPublica, ...extra }));
  const apply = (ex: ReturnType<typeof read>['data'], mode: 'NEW' | 'MERGE' = 'NEW', base = createInitialState()) => {
    const next = applyExtraction(base, ex, defaultSelection(ex), mode);
    return { next, regime: next.regimes.find((r) => r.id === next.defaultRegimeId)! };
  };
  const estado = { aplicavel: true, natureza: 'REMUNERATORIA', alimentar: true, devedor: 'ESTADO_MUNICIPIO' };

  it('devedor público sem regime sugerido: monta o regime e o liga às parcelas', () => {
    const { data } = read({ ...estado, dataExpedicao: '10/11/2025' });
    const { next, regime } = apply(data);
    expect(regime.name).toBe('Fazenda Pública – Estado, DF ou Município (precatório expedido em 10/11/2025)');
    expect(regime.periods.find((p) => p.label.startsWith('Prazo constitucional'))?.startDate).toBe('2025-11-10');
    expect(regime.periods.find((p) => p.capBySelic)?.startDate).toBe('2028-01-01');
    expect(regime.periods[1].endDate).toBe('2025-07-31');
    expect(next.parcels[0].regimeId).toBe(regime.id);
    expect(next.regimes.some((r) => /^Cível/.test(r.name))).toBe(false);
    expect(next.fazendaPublica).toMatchObject({ enabled: true, alimentar: true });
    expect(runCalculation(next, null).parcelResults).toHaveLength(4);
  });

  it('distingue RPV de precatório e avisa quando a IA não informa', () => {
    const rpv = read({ ...estado, dataExpedicao: '2025-11-10', requisitorio: 'RPV' });
    expect(apply(rpv.data).regime.name).toContain('RPV expedida em 10/11/2025');
    expect(rpv.warnings.some((w) => /precatório ou RPV/.test(w))).toBe(false);
    const semTipo = read({ ...estado, dataExpedicao: '2025-11-10' });
    expect(semTipo.data.fazendaPublica?.requisitorio).toBe('PRECATORIO');
    expect(semTipo.warnings.some((w) => /precatório ou RPV/.test(w))).toBe(true);
  });

  it('sem expedição, a EC 136 não entra e a revisão avisa', () => {
    const { data } = read({ ...estado, devedor: 'UNIAO', dataExpedicao: null }, { regime: { presetId: 'preset-fazenda' } });
    const { regime } = apply(data);
    expect(regime.name).toContain('União (requisitório não expedido)');
    expect(regime.periods.some((p) => p.capBySelic)).toBe(false);
    expect(reviewWarnings(data, '2026-12-14').some((w) => /ainda não expedido/.test(w))).toBe(true);
  });

  it('troca o regime cível pelo da Fazenda e avisa; mantém a SELIC pura', () => {
    const civil = read(estado, { regime: { presetId: 'preset-civel-tema1368' } });
    expect(civil.data.regime?.presetId).toBe('preset-fazenda');
    expect(civil.warnings.some((w) => /regime cível/.test(w))).toBe(true);
    const selic = read(estado, { regime: { presetId: 'preset-selic-pura' } });
    expect(selic.data.regime?.presetId).toBe('preset-selic-pura');
    expect(reviewWarnings(selic.data, '2026-12-14').some((w) => /não é o da Fazenda/.test(w))).toBe(true);
  });

  it('devedor particular continua no regime cível', () => {
    const { data } = read({ aplicavel: false }, { regime: { presetId: 'preset-civel-tema1368' } });
    expect(apply(data).regime.name).toMatch(/^Cível/);
  });

  it('identifica o devedor pelas partes e não adivinha quando não dá', () => {
    const de = (...nomes: string[]) =>
      inferDevedor(nomes.map((nome) => ({ nome, documento: null, polo: 'EXECUTADO' as const, pagina: null, trecho: null })));
    expect(de('INSS - Instituto Nacional do Seguro Social')).toBe('UNIAO');
    expect(de('União Federal (Fazenda Nacional)')).toBe('UNIAO');
    expect(de('UNIÃO')).toBe('UNIAO');
    expect(de('Município de União dos Palmares')).toBe('ESTADO_MUNICIPIO');
    expect(de('Distrito Federal')).toBe('ESTADO_MUNICIPIO');
    expect(de('União', 'Estado do Ceará')).toBeNull();
    expect(de('Autarquia X')).toBeNull();

    const { data } = read({ aplicavel: true });
    expect(data.fazendaPublica?.devedor).toBeNull();
    expect(resolveRegime(data)).toBeNull();
    expect(reviewWarnings(data, '2026-12-14').some((w) => /Devedor público não identificado/.test(w))).toBe(true);
  });

  it('aceita o id com a esfera do devedor e avisa sobre data ilegível', () => {
    const { data, warnings } = read(
      { ...estado, dataExpedicao: 'em breve' },
      { regime: { presetId: 'preset-fazenda-estado-municipio' } }
    );
    expect(data.regime?.presetId).toBe('preset-fazenda');
    expect(warnings.some((w) => /data ilegível/.test(w))).toBe(true);
  });

  it('a multa do art. 523 vem desmarcada', () => {
    const { data } = read(estado);
    expect(defaultSelection(data).multa523).toBe(false);
    expect(apply(data).next.fines.find((f) => f.type === 'ART_523_CPC')?.enabled).toBe(false);
    expect(reviewWarnings(data, '2026-12-14').some((w) => /art\. 534/.test(w))).toBe(true);
  });

  it('acrescentar com outro critério anterior à expedição não reaproveita o regime antigo', () => {
    const first = apply(read(estado).data).next;
    const { next, regime } = apply(read({ ...estado, criterioPrevio: 'LEGISLACAO' }).data, 'MERGE', first);
    expect(regime.description).toContain('IPCA-E + juros da poupança, critério');
    expect(next.regimes).toHaveLength(first.regimes.length + 1);
    // Repetir o mesmo não duplica
    expect(apply(read(estado).data, 'MERGE', first).next.regimes).toHaveLength(first.regimes.length);
  });

  it('o prompt e o esquema pedem devedor e expedição, e a página do requisitório é selecionada', () => {
    expect(buildPrompt('x')).toContain('- preset-fazenda:');
    expect(buildPrompt('x')).toContain('"dataExpedicao"');
    const faz = (geminiResponseSchema() as any).properties.fazendaPublica.properties;
    expect(faz.devedor.enum).toEqual(['UNIAO', 'ESTADO_MUNICIPIO']);
    const many = analyzePages(
      Array.from({ length: 60 }, (_, i) => ({
        fileName: 'p.pdf',
        page: i + 1,
        text:
          i === 40 ? 'Certifico que foi expedida a\nRPV nº 123' : i === 50 ? 'Expeça-se carta precatória para oitiva' : `Despacho de mero expediente ${i}`,
      }))
    );
    expect(autoSelectPages(many).has(41)).toBe(true);
    expect(autoSelectPages(many).has(51)).toBe(false);
  });
});

describe('preenchimento com IA – páginas e prompt', () => {
  const pages = analyzePages([
    { fileName: 'proc.pdf', page: 1, text: 'EXCELENTÍSSIMO SENHOR JUIZ\nDá-se à causa o valor de R$ 15.000,00' },
    {
      fileName: 'proc.pdf',
      page: 2,
      text: 'SENTENÇA\nAnte o exposto, JULGO PROCEDENTE o pedido e condeno o réu.\nAssinado eletronicamente por: Fulano - 20/02/2024\nNum. 123456 - Pág. 1',
    },
    { fileName: 'proc.pdf', page: 3, text: '   ' },
  ]);

  it('remove rodapés do PJe e marca páginas sem texto', () => {
    expect(pages[1].clean).not.toMatch(/Assinado eletronicamente/);
    expect(pages[1].clean).not.toMatch(/Num\. 123456/);
    expect(pages[1].tags).toContain('dispositivo');
    expect(pages[2].empty).toBe(true);
    expect(cleanPageText('a     b')).toBe('a  b');
  });

  it('processo curto vai inteiro; longo só com páginas relevantes', () => {
    expect([...autoSelectPages(pages)].sort()).toEqual([1, 2]);
    const many = analyzePages(
      Array.from({ length: 60 }, (_, i) => ({
        fileName: 'p.pdf',
        page: i + 1,
        text: i === 40 ? 'Certifico o TRÂNSITO EM JULGADO da sentença' : `Despacho de mero expediente ${i}`,
      }))
    );
    const sel = autoSelectPages(many);
    expect(sel.has(1) && sel.has(2) && sel.has(3)).toBe(true);
    expect(sel.has(41)).toBe(true);
    expect(sel.has(20)).toBe(false);
  });

  it('monta o Markdown com o número de página citável e oculta dados pessoais', () => {
    const md = buildDocumentMarkdown(pages, new Set([1, 2]), true);
    expect(md).toMatch(/# Arquivo: proc\.pdf/);
    expect(md).toMatch(/## Página 2/);
    expect(maskPersonalData('CPF 123.456.789-00, CNPJ 12.345.678/0001-90, a@b.com, (85) 99999-1234')).toBe(
      'CPF [CPF], CNPJ [CNPJ], [E-MAIL], [TELEFONE]'
    );
    // Datas e números de processo não são confundidos com telefone
    expect(maskPersonalData('0201234-56.2023.8.06.0001 de 2020-2024')).toBe('0201234-56.2023.8.06.0001 de 2020-2024');
  });

  it('o prompt lista os regimes e inclui ou não o documento', () => {
    const p = buildPrompt('## Página 1\n\ntexto');
    expect(p).toContain('preset-civel-tema1368');
    expect(p).toContain('<documento>');
    const attached = buildPrompt('## Página 1\n\ntexto', { pdfAttached: true });
    expect(attached).not.toContain('<documento>');
    expect(attached).toContain('PDF anexado');
  });
});
