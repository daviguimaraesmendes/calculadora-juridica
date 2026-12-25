/**
 * Exporta o cálculo em .PJC, o formato de troca do PJe-Calc: um ZIP com um XML em ISO-8859-1.
 * O arquivo sai sem liquidação e sem código de conferência: INSS, IR, custas e o total oficial são apurados
 * pelo próprio PJe-Calc, depois de importar. Cada verba vai como "Informada", com os valores mês a mês.
 */
import { MARCO_LEI_14905 } from './atualizacao';
import { fimDoMes, maior, menor } from './datas';
import type { CalculoTrabalhista, Ocorrencia, Verba } from './types';
import { fimContrato, salarioEm } from './verbas';

type Valor = string | number | boolean | null;

const escapar = (s: string) =>
  s
    // Caracteres de controle não são aceitos em XML
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/[–—]/g, '-')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[^\u0000-\u00ff]/gu, (c) => `&#${c.codePointAt(0)};`);

const tag = (nome: string, conteudo: string) => `<${nome}>${conteudo}</${nome}>`;
const campo = (nome: string, v: Valor) => tag(nome, typeof v === 'string' ? escapar(v) : String(v));
const campos = (o: Record<string, Valor>) => Object.entries(o).map(([k, v]) => campo(k, v)).join('');
const nulos = (...nomes: string[]) => nomes.map((n) => campo(n, null)).join('');
const conjunto = (...nomes: string[]) => nomes.map((n) => tag(n, tag('Set', ''))).join('');
const lista = (...nomes: string[]) => nomes.map((n) => tag(n, tag('List', ''))).join('');
const ref = (nome: string, classe: string, id: number) => tag(nome, tag(classe, campo('internalRef', id)));
const externo = (nome: string, classe: string, id: number) => tag(nome, tag(classe, campo('externalRef', id)));

/** Meia-noite em Brasília (GMT-3), em milissegundos. */
const ms = (iso: string): number => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10), 3);

const ID = 10;
const CALCULO = ref('calculo', 'Calculo', ID);
const NOVO = { id: ID, versao: 0 };

interface NumeroProcesso {
  numero: number | null;
  digito: number | null;
  ano: number | null;
  regiao: number | null;
  vara: number | null;
}

/** Dígito verificador do CNJ (Resolução nº 65/2008), módulo 97. */
const digitoCnj = (numero: string, ano: string, regiao: string, vara: string) =>
  98 - Number(BigInt(`${numero}${ano}5${regiao}${vara}00`) % 97n);

/** O PJe-Calc recusa o arquivo inteiro se o número do processo não conferir. */
export const processoValido = (texto: string) => !texto.trim() || lerProcesso(texto).numero !== null;

/** Só aceita número da Justiça do Trabalho no padrão do CNJ (NNNNNNN-DD.AAAA.5.TR.OOOO). */
export function lerProcesso(texto: string): NumeroProcesso {
  const m = texto.replace(/\D/g, '').match(/^(\d{7})(\d{2})(\d{4})5(\d{2})(\d{4})$/);
  if (!m || digitoCnj(m[1], m[3], m[4], m[5]) !== +m[2]) return { numero: null, digito: null, ano: null, regiao: null, vara: null };
  return { numero: +m[1], digito: +m[2], ano: +m[3], regiao: +m[4], vara: +m[5] };
}

function ocorrencia(idVerba: number, o: Ocorrencia, v: Verba, limites: [string, string], id: () => number, original = ''): string {
  const devido = o.devido.toFixed(2);
  const pago = o.pago.toFixed(2);
  return tag(
    'OcorrenciaDeVerba',
    campos({
      id: id(),
      versao: 0,
      dataInicial: ms(maior(`${o.ym}-01`, limites[0])),
      dataFinal: ms(menor(fimDoMes(o.ym), limites[1])),
    }) +
      nulos('divisor', 'multiplicador', 'quantidade', 'quantidadeIntegral') +
      campos({ dobra: false, devido, devidoIntegral: devido, pago, pagoIntegral: pago, ativo: true, valor: 'INFORMADO', comporPrincipal: 'SIM' }) +
      nulos('base', 'baseIntegral', 'dataInicialPeriodoAquisitivo', 'dataFinalPeriodoAquisitivo') +
      campos({
        feriasIndenizadas: false,
        feriasComAbono: false,
        indiceAcumulado: null,
        caracteristica: v.caracteristica,
        ocorrenciaDePagamento: 'MENSAL',
      }) +
      ref('verbaDeCalculo', 'Informada', idVerba) +
      (original ? tag('ocorrenciaOriginal', original) : campo('ocorrenciaOriginal', null))
  );
}

/** Nomes sem repetição e dentro do limite da coluna do PJe-Calc. */
function nomesUnicos(textos: string[], limite: number): string[] {
  const usados = new Set<string>();
  return textos.map((texto) => {
    const base = texto.toUpperCase().replace(/[–—]/g, '-');
    let nome = base.slice(0, limite).trim();
    for (let n = 2; usados.has(nome); n++) nome = `${base.slice(0, limite - 5).trim()} (${n})`;
    usados.add(nome);
    return nome;
  });
}

function verbaInformada(v: Verba, idVerba: number, ordem: number, limites: [string, string], id: () => number, nome: string, resumido: string): string {
  const primeira = v.ocorrencias[0];
  const ultima = v.ocorrencias[v.ocorrencias.length - 1];
  const fixa = v.ocorrencias.every((o) => o.devido === primeira.devido && o.pago === primeira.pago);
  return tag(
    'Informada',
    campos({
      id: idVerba,
      versao: 0,
      nome,
      descricao: resumido,
      tipoVariacaoParcela: fixa ? 'FIXA' : 'VARIAVEL',
      incidenciaINSS: v.inss,
      incidenciaIRPF: v.irpf,
      incidenciaFGTS: false,
      incidenciaPrevidenciaPrivada: false,
      incidenciaPensaoAlimenticia: false,
      caracteristica: v.caracteristica,
      ocorrenciaDePagamento: 'MENSAL',
      jurosDoAjuizamento: 'OCORRENCIAS_VENCIDAS',
      gerarPrincipal: 'DIFERENCA',
      periodoInicial: ms(maior(`${primeira.ym}-01`, limites[0])),
      periodoFinal: ms(menor(fimDoMes(ultima.ym), limites[1])),
      zeraValorNegativo: false,
      comentarios: v.memoria.slice(0, 250),
      gerarReflexo: 'DIFERENCA',
      aplicarProporcionalidade: false,
      ativo: true,
      comporPrincipal: 'SIM',
      verbaAlterada: false,
      salarioCategoriaValorDevido: null,
      salarioCategoriaValorPago: null,
      excluirFaltaJustificada: false,
      excluirFaltaNaoJustificada: false,
      excluirFeriasGozadas: false,
      ordem,
    }) +
      CALCULO +
      externo('assuntoCnj', 'AssuntoCnj', v.assunto) +
      tag(
        'formula',
        tag(
          'FormulaInformada',
          campos({ id: idVerba, versao: 0 }) +
            tag('constante', tag('Constante', campo('valor', primeira.devido.toFixed(2)))) +
            ref('verbaDeCalculo', 'Informada', idVerba) +
            tag(
              'valorPago',
              tag(
                'ValorPago',
                campos({
                  id: idVerba,
                  tipo: 'INFORMADO',
                  valorInformado: primeira.pago.toFixed(2),
                  quantidade: null,
                  aplicarProporcionalidade: false,
                  baseTabelada: null,
                })
              )
            )
        )
      ) +
      tag(
        'ocorrencias',
        tag('List', completar(v.ocorrencias).map((o) => ocorrencia(idVerba, o, v, limites, id, ocorrencia(idVerba, o, v, limites, id))).join(''))
      ) +
      lista(
        'historicosDaVerbaDoValorDevido',
        'historicosDaVerbaDoValorPago',
        'cartoesDePontoDaVerbaQuantidade',
        'cartoesDePontoDaVerbaDivisor',
        'valesTransportesDoValorDevido',
        'valesTransportesDoValorPago'
      )
  );
}

/** O PJe-Calc espera uma ocorrência por mês do período: os meses sem valor vão com zero. */
function completar(oc: Ocorrencia[]): Ocorrencia[] {
  const porMes = new Map(oc.map((o) => [o.ym, o]));
  const out: Ocorrencia[] = [];
  const fim = oc[oc.length - 1].ym;
  for (let ym = oc[0].ym; ym <= fim; ) {
    out.push(porMes.get(ym) ?? { ym, devido: 0, pago: 0 });
    const m = +ym.slice(5);
    ym = m === 12 ? `${+ym.slice(0, 4) + 1}-01` : `${ym.slice(0, 5)}${String(m + 1).padStart(2, '0')}`;
  }
  return out;
}

function parametrosDeAtualizacao(ajuizamento: string): string {
  const combinacao = (classe: string, id: number, dados: Record<string, Valor>) =>
    tag(classe, campos({ id, versao: 0, ...dados }) + ref('parametrosDeAtualizacao', 'ParametrosDeAtualizacao', ID));
  const comSelic = ajuizamento < MARCO_LEI_14905;
  const marco = ms(comSelic ? MARCO_LEI_14905 : ajuizamento);
  const indices =
    (comSelic
      ? combinacao('CombinacaoDeIndice', 21, { outroIndiceTrabalhista: 'SELIC', apartirDeOutroIndice: ms(ajuizamento) })
      : '') + combinacao('CombinacaoDeIndice', 22, { outroIndiceTrabalhista: 'IPCA', apartirDeOutroIndice: marco });
  const juros =
    (comSelic ? combinacao('CombinacaoDeJuros', 31, { outroJuros: 'SEM_JUROS', apartirDeOutroJuros: ms(ajuizamento) }) : '') +
    combinacao('CombinacaoDeJuros', 32, { outroJuros: 'TAXA_LEGAL', apartirDeOutroJuros: marco });
  const LEI_11941 = ms('2009-03-05');
  return tag(
    'parametrosDeAtualizacao',
    tag(
      'ParametrosDeAtualizacao',
      campos({
        ...NOVO,
        indiceTrabalhista: 'IPCAE',
        outroIndiceTrabalhista: null,
        combinarOutroIndice: true,
        apartirDeOutroIndice: null,
        ignorarTaxaNegativa: false,
        jurosPadrao: null,
        entePublico: null,
        apertirDe: null,
        juros: 'TRD_SIMPLES',
        aplicarJurosFasePreJudicial: true,
        combinarOutroJuros: true,
        baseDeJurosDasVerbas: 'VERBAS',
        indiceDeCorrecaoDoFGTS: 'UTILIZAR_INDICE_TRABALHISTA',
        jurosDeFgtsComJam: false,
        indiceDeCorrecaoDePrevidenciaPrivada: 'UTILIZAR_INDICE_TRABALHISTA',
        outroIndiceDeCorrecaoDePrevidenciaPrivada: null,
        jurosDePrevidenciaPrivada: false,
        indiceDeCorrecaoDasCustas: 'UTILIZAR_INDICE_TRABALHISTA',
        outroIndiceDeCorrecaoDasCustas: null,
        jurosDeCustas: false,
        correcaoTrabalhistaDosSalariosDevidosDoINSS: true,
        jurosTrabalhistasDosSalariosDevidosDoINSS: false,
        aplicarAteDosSalariosDevidosDoINSS: null,
        correcaoPrevidenciariaDosSalariosDevidosDoINSS: false,
        jurosPrevidenciariosDosSalariosDevidosDoINSS: false,
        aplicarMultaDosSalariosDevidosDoINSS: false,
        tipoDeMultaDosSalariosDevidosDoINSS: 'URBANA',
        pagamentoDaMultaDosSalariosDevidosDoINSS: 'INTEGRAL',
        salarioDevidoFormaAplicacao: null,
        salarioPagoFormaAplicacao: 'MES_A_MES',
        correcaoTrabalhistaDosSalariosPagosDoINSS: false,
        jurosTrabalhistasDosSalariosPagosDoINSS: false,
        aplicarAteDosSalariosPagosDoINSS: null,
        correcaoPrevidenciariaDosSalariosPagosDoINSS: true,
        jurosPrevidenciariosDosSalariosPagosDoINSS: true,
        aplicarMultaDosSalariosPagosDoINSS: true,
        tipoDeMultaDosSalariosPagosDoINSS: 'URBANA',
        pagamentoDaMultaDosSalariosPagosDoINSS: 'INTEGRAL',
        dataInicialDoJurosPadrao: null,
        dataFinalDoJurosPadrao: null,
        dataInicialDoJurosFazendaPublica: null,
        dataFinalDoJurosFazendaPublica: null,
        correcaoDasCustas: true,
        lei11941: true,
        apartirDeLei11941: LEI_11941,
        apartirDeLei11941Multa: null,
        lei11941Pago: false,
        lei11941Multa: true,
        apartirDeLei11941Pago: LEI_11941,
        lei11941PagoMulta: false,
        apartirDeLei11941PagoMulta: null,
        informacaoUltimoIndice: '',
        informacaoUltimoIndiceAtualizacao: '',
      }) +
        CALCULO +
        conjunto('listaDeExcecaoDeJurosDaAtualizacao') +
        tag('listaDeCombinacaoDeIndices', tag('Set', indices)) +
        tag('listaDeCombinacaoDeJuros', tag('Set', juros))
    )
  );
}

function fgtsInssIr(de: number, ate: number): string {
  const fgts = tag(
    'fgts',
    tag(
      'Fgts',
      campos({
        ...NOVO,
        periodoInicial: de,
        periodoFinal: ate,
        destinoDoFgts: 'DEPOSITAR',
        aliquota: 'OITO_POR_CENTO',
        multa: false,
        excluirAvisoDaMulta: true,
        tipoDoValorDaMulta: 'CALCULADA',
        valorInformadoDaMulta: null,
        multaDoFgts: 'QUARENTA_POR_CENTO',
        incidenciaDoFgts: 'SOBRE_O_TOTAL_DEVIDO',
        multaDoArtigo467: false,
        multa10: false,
        contribuicaoSocial05: false,
        deduzirDoFGTS: false,
        incidenciaPensaoAlimenticia: false,
        incidenciaPensaoAlimenticiaSobreMulta: false,
        indiceMulta: null,
        indiceMulta467: null,
        taxaDeJurosParaDataDemissao: null,
        comporPrincipal: 'SIM',
      }) +
        CALCULO +
        conjunto('operacoesDeFgts', 'ocorrencias')
    )
  );
  const periodoInss = { dataInicioPeriodo: de, dataTerminoPeriodo: ate };
  const refInss = ref('inss', 'Inss', ID);
  const inss = tag(
    'inss',
    tag(
      'Inss',
      campos({
        ...NOVO,
        tipoAliquotaSegurado: 'SEGURADO_EMPREGADO',
        aliquotaSeguradoFixa: null,
        limitarTeto: true,
        tipoAliquotaEmpregador: 'FIXA',
        aliquotaEmpresaFixa: '20.0000',
        aliquotaRATFixa: '3.0000',
        aliquotaTerceirosFixa: null,
        apurarEmpresaPorAtividade: false,
        apurarRATPorAtividade: false,
        apurarTerceirosPorAtividade: false,
        atividadeEconomica: null,
        apurarInssSobreSalariosPagos: false,
      }) +
        CALCULO +
        lista('aliquotasPorPeriodos', 'periodosComOpcaoSimples') +
        tag(
          'inssSobreSalariosDevidos',
          tag(
            'InssSobreSalariosDevidos',
            campos({ id: ID, apurarInssSegurado: true, cobrarInssDoReclamante: true, corrigirDescontoReclamante: false, versao: 0, ...periodoInss }) +
              conjunto('ocorrencias', 'ocorrenciasAtualizacao') +
              refInss
          )
        ) +
        tag(
          'inssSobreSalariosPagos',
          tag('InssSobreSalariosPagos', campos({ ...NOVO, ...periodoInss }) + conjunto('ocorrencias', 'ocorrenciasAtualizacao') + refInss)
        )
    )
  );
  const irpf = tag(
    'irpf',
    tag(
      'Irpf',
      campos({
        ...NOVO,
        apurarImpostoRenda: true,
        incidirSobreJurosDeMora: false,
        cobrarDoReclamado: false,
        considerarTributacaoExclusiva: false,
        considerarTributacaoEmSeparado: false,
        regimeDeCaixa: false,
        deduzirContribuicaoSocialDevidaPeloReclamante: true,
        deduzirPrevidenciaPrivada: true,
        deduzirPensaoAlimenticia: true,
        deduzirHonorariosDevidosPeloReclamante: true,
        aposentadoMaiorQue65Anos: false,
        possuiDependentes: false,
        quantidadeDependentes: 0,
      }) +
        nulos('dataInicioAnosAnteriores', 'dataFimAnosAnteriores', 'dataInicioAnoRecebimento', 'dataFimAnoRecebimento', 'qtdMesesRendimentoTributaveis') +
        CALCULO +
        conjunto('ocorrencias', 'ocorrenciasAtualizacao', 'ocorrenciasPagamento')
    )
  );
  return fgts + inss + irpf;
}

function demaisModulos(): Record<'previdencia' | 'pensao' | 'custas' | 'seguro' | 'familia', string> {
  const previdencia = tag(
    'previdenciaPrivada',
    tag('PrevidenciaPrivada', campos({ ...NOVO, apurarPrevidenciaPrivada: false }) + CALCULO + conjunto('aliquotas', 'ocorrencias'))
  );
  const pensao = tag(
    'pensaoAlimenticia',
    tag(
      'PensaoAlimenticia',
      campos({ ...NOVO, apurarPensaoAlimenticia: false, aliquota: null, incidirSobreJuros: false }) +
        nulos('valorBaseVerbas', 'valorBaseVerbasTributaveis', 'valorBaseFgts', 'valorBaseMultaDoFgts') +
        campo('origemRegistro', 'CALCULO') +
        nulos('dataEvento', 'folhaDoEvento', 'percPrincipalTributavel', 'percPrincipalNaoTributavel') +
        campos({ incidirSobrePrincipalTributavel: true, incidirSobrePrincipalNaoTributavel: false }) +
        CALCULO
    )
  );
  const custas = tag(
    'custasJudiciais',
    tag(
      'CustasJudiciais',
      campos({
        ...NOVO,
        baseParaCustasCalculadas: 'BRUTO_DEVIDO_AO_RECLAMANTE_MAIS_DEBITOS_RECLAMADO',
        tipoDeCustasDeConhecimentoDoReclamante: 'NAO_SE_APLICA',
        dataVencimentoConhecimentoDoReclamante: null,
        valorDeConhecimentoDoReclamante: null,
        tipoDeCustasDeConhecimentoDoReclamado: 'CALCULADA_2_POR_CENTO',
        dataVencimentoConhecimentoDoReclamado: null,
        valorConhecimentoDoReclamado: null,
        tipoDeCustasDeLiquidacao: 'NAO_SE_APLICA',
      }) +
        nulos(
          'dataVencimentoCustasDeLiquidacao', 'valorCustasDeLiquidacao', 'dataVencimentoCustasFixas', 'qtdeAtosUrbanos',
          'qtdeAtosRurais', 'qtdeAgravosDeInstrumento', 'qtdeAgravosDePeticao', 'qtdeImpugnacaoSentenca',
          'qtdeEmbargosArrematacao', 'qtdeEmbargosExecucao', 'qtdeEmbargosTerceiros', 'qtdeRecursoRevista',
          'valorBaseCustasCalculadas', 'indiceCorrecaoCustasConhecimentoReclamante', 'taxaJurosCustasConhecimentoReclamante',
          'indiceCorrecaoCustasConhecimentoReclamado', 'taxaJurosCustasConhecimentoReclamado', 'indiceCorrecaoCustasLiquidacao',
          'taxaJurosCustasLiquidacao', 'indiceCorrecaoCustasFixas', 'taxaJurosCustasFixas', 'pisoCustasConhecimentoReclamante',
          'pisoCustasConhecimentoReclamado', 'tetoCustasConhecimentoReclamante', 'tetoCustasConhecimentoReclamado',
          'tetoCustasLiquidacao', 'valorAtosUrbanos', 'valorAtosRurais', 'valorAgravoInstrumento', 'valorAgravoPeticao',
          'valorImpuganacaoSentenca', 'valorEmbargosArrematacao', 'valorEmbargosExecucao', 'valorEmbargosTerceiros',
          'valorRecursoRevista', 'folhaDoEvento'
        ) +
        campos({ tipoCobrancaReclamante: 'DESCONTAR_CREDITO', aplicarTetoCustasConhecimentoCalcExterno: false }) +
        CALCULO +
        conjunto('autosJudiciais', 'custasFixasAtualizacao', 'armazenamentos', 'custasPagasDoReclamado', 'custasPagasDoReclamante')
    )
  );
  const ZERO = '0.00';
  const seguro = tag(
    'seguroDesemprego',
    tag(
      'SeguroDesemprego',
      campos({
        ...NOVO,
        apurarSeguroDesemprego: false,
        empregadoDomestico: false,
        tipoValorDoSeguroDesemprego: 'CALCULADO',
        tipoSolicitacao: null,
        numeroDeParcelas: 0,
        tipoSalarioPago: 'HISTORICO_SALARIAL',
        remuneracaoMensal: ZERO,
        limiteFaixa1: ZERO,
        valorPercentualFaixa1: ZERO,
        valorPercentualFaixa2: ZERO,
        somaFaixa2: ZERO,
        valorPiso: ZERO,
        valorTeto: ZERO,
        valorSeguroDesemprego: ZERO,
        indiceDeCorrecao: ZERO,
        taxaDeJuros: ZERO,
        comporPrincipal: 'SIM',
      }) +
        CALCULO +
        conjunto('itensHistoricoSalarialDeSegudoDesemprego', 'itensSalarioDevidoDeSeguroDesemprego')
    )
  );
  const familia = tag(
    'salarioFamilia',
    tag(
      'SalarioFamilia',
      campos({
        ...NOVO,
        apurarSalarioFamilia: false,
        quantFilhosMenores14Anos: null,
        dataInicial: null,
        dataFinal: null,
        tipoSalarioPago: 'HISTORICO_SALARIAL',
        comporPrincipal: 'SIM',
      }) +
        CALCULO +
        lista('variacaoQuantidadesFilhos') +
        conjunto('itensHistoricoSalarial', 'itensSalarioDevido', 'ocorrencias')
    )
  );
  return { previdencia, pensao, custas, seguro, familia };
}

export function gerarXml(calc: CalculoTrabalhista, verbas: Verba[], hoje: string): string {
  const c = calc.contrato;
  if (c.municipio === null) throw new Error('Escolha o município da prestação de serviços: o PJe-Calc não importa sem ele.');
  if (!processoValido(c.processo)) throw new Error('Confira o número do processo: o dígito não bate ou ele não é da Justiça do Trabalho.');
  if (!verbas.length) throw new Error('Não há verbas para exportar.');
  const fim = fimContrato(c);
  const [de, ate] = [ms(c.admissao), ms(fim)];
  const ativo = c.motivo === 'ATIVO';
  const ultima = salarioEm(c, fim.slice(0, 7));
  const maiorSalario = Math.max(...c.salarios.map((s) => s.valor), ultima) + c.mediaVariavel;
  const m = demaisModulos();
  const p = lerProcesso(c.processo);
  const nomes = nomesUnicos(verbas.map((v) => v.nome), 120);
  const resumidos = nomesUnicos(verbas.map((v) => v.nome.replace(' – reflexo de ', ' s/ ')), 50);
  let seq = 1000;
  const id = () => seq++;
  const semDocumento = { tipoDocumentoFiscal: null, numeroDocumentoFiscal: null };

  const processo = tag(
    'processo',
    tag(
      'Processo',
      campos({ id: ID, versao: 0, valorDaCausa: null, dataAutuacao: null }) +
        CALCULO +
        tag(
          'identificador',
          tag('IdentificadorDoProcesso', campos({ numero: p.numero, ano: p.ano, justica: 5, regiao: p.regiao, vara: p.vara, digito: p.digito }))
        ) +
        tag(
          'reclamante',
          tag('Reclamante', campos({ tipoDocumentoPrevidenciario: null, numeroDocumentoPrevidenciario: null, nome: c.reclamante.trim() || null, ...semDocumento }))
        ) +
        tag('reclamado', tag('Reclamado', campos({ nome: c.reclamada.trim() || null, ...semDocumento }))) +
        lista('advogadosReclamante', 'advogadosReclamado')
    )
  );

  const corpo =
    campos({
      id: ID,
      versao: 0,
      atualizacao: null,
      hashCodeLiquidacao: null,
      dataCriacao: ms(hoje),
      dataAdmissao: de,
      dataDemissao: ativo ? null : ate,
      dataAjuizamento: ms(c.ajuizamento),
      valorUltimaRemuneracao: (ultima + c.mediaVariavel).toFixed(2),
      valorMaiorRemuneracao: maiorSalario.toFixed(2),
      dataInicioCalculo: de,
      dataTerminoCalculo: ate,
      valorCargaHorariaPadrao: c.divisor.toFixed(4),
      sabadoDiaUtil: true,
      projetaAvisoIndenizado: false,
      consideraFeriadoEstadual: true,
      prescricaoFgts: false,
      prescricaoQuinquenal: false,
      limitarAvosAoPeriodoDoCalculo: false,
      zeraValorNegativo: false,
      consideraFeriadoMunicipal: true,
      tipoCalculo: 'ADVOGADO',
      prazoFeriasProporcional: null,
      dataDeLiquidacao: null,
      regimeDoContrato: 'INTEGRAL',
      indicesAcumulados: 'MES_SUBSEQUENTE_AO_VENCIMENTO',
      usuarioCriador: 'offline',
      apuracaoPrazoDoAvisoPrevio: 'APURACAO_CALCULADA',
      prazoAvisoInformado: null,
      ativo: true,
      processoInformadoManualmente: true,
      comentarios: 'Valores mensais apurados na Calculadora Jurídica. Conferir incidências, INSS, IR, custas e honorários antes de liquidar.',
      idSetor: 0,
      instancia: null,
      validado: false,
      hashCalculoCorreto: false,
      hashAtualizacaoCorreto: false,
      diaFechamentoMes: 31,
      calculoExterno: false,
      parcelasAtualizaveisCreditosReclamante: null,
      parcelasAtualizaveisDescontoCreditosReclamante: null,
      parcelasAtualizaveisOutrosDebitosReclamado: null,
      parcelasAtualizaveisDebitosReclamante: null,
      versaoDoSistema: 'Web-1.0',
    }) +
    processo +
    externo('municipio', 'Municipio', c.municipio) +
    tag('verbas', tag('Set', verbas.map((v, i) => verbaInformada(v, 501 + i, i + 1, [c.admissao, fim], id, nomes[i], resumidos[i])).join(''))) +
    conjunto('historicosSalariais', 'listaDeFerias', 'apuracoesDeJuros', 'excecoesDaCargaHoraria', 'excecoesDoSabado', 'faltas') +
    fgtsInssIr(de, ate) +
    m.previdencia +
    m.pensao +
    parametrosDeAtualizacao(c.ajuizamento) +
    conjunto('multas', 'honorarios') +
    m.custas +
    m.seguro +
    m.familia +
    conjunto(
      'pontosFacultativos', 'historicosValidacao', 'historicosValidacaoAtualizacao', 'cartoesDePonto', 'pagamentos',
      'apuracoesCartaoDePonto', 'apuracoesDiariasCartaoDePonto', 'excecoesDoFechamentoDeCartaoDePonto'
    );
  return `<?xml version="1.0" encoding="ISO-8859-1"?>${tag('Calculo', corpo)}`;
}

// ---- ZIP ------------------------------------------------------------------------------------

function crc32(dados: Uint8Array): number {
  let crc = ~0;
  for (const b of dados) {
    crc ^= b;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

/** ZIP com um único arquivo, sem compressão. */
export function zipar(nome: string, dados: Uint8Array): Uint8Array<ArrayBuffer> {
  const nomeBytes = new TextEncoder().encode(nome);
  const crc = crc32(dados);
  const comum = (v: DataView, o: number) => {
    v.setUint16(o, 20, true);
    v.setUint16(o + 6, 0, true);
    v.setUint16(o + 8, 0x21, true); // 01/01/1980
    v.setUint32(o + 10, crc, true);
    v.setUint32(o + 14, dados.length, true);
    v.setUint32(o + 18, dados.length, true);
    v.setUint16(o + 22, nomeBytes.length, true);
  };
  const inicioCentral = 30 + nomeBytes.length + dados.length;
  const tamanhoCentral = 46 + nomeBytes.length;
  const out = new Uint8Array(inicioCentral + tamanhoCentral + 22);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x04034b50, true);
  comum(v, 4);
  out.set(nomeBytes, 30);
  out.set(dados, 30 + nomeBytes.length);
  v.setUint32(inicioCentral, 0x02014b50, true);
  v.setUint16(inicioCentral + 4, 20, true);
  comum(v, inicioCentral + 6);
  out.set(nomeBytes, inicioCentral + 46);
  const fim = inicioCentral + tamanhoCentral;
  v.setUint32(fim, 0x06054b50, true);
  v.setUint16(fim + 8, 1, true);
  v.setUint16(fim + 10, 1, true);
  v.setUint32(fim + 12, tamanhoCentral, true);
  v.setUint32(fim + 16, inicioCentral, true);
  return out;
}

const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

export function gerarPjc(calc: CalculoTrabalhista, verbas: Verba[], hoje: string): { nome: string; dados: Uint8Array<ArrayBuffer> } {
  const base =
    (calc.contrato.processo.replace(/\D/g, '') || calc.contrato.reclamante)
      .normalize('NFD')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
      .slice(0, 40) || 'calculo';
  const nome = `trabalhista-${base}.PJC`;
  return { nome, dados: zipar(nome, latin1(gerarXml(calc, verbas, hoje))) };
}
