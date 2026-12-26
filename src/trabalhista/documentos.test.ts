import { describe, expect, it } from 'vitest';
import { lerContracheque } from './contracheque';
import { aplicarContracheques, aplicarPonto, faixasSalariais, pagasPorMes, VERBAS_DO_PONTO } from './documentos';
import { calculoExemplo } from './padrao';
import { gerarPjc } from './pjc';
import { interpretarPjc, lerPjc, lerXml } from './pjcLeitura';
import { apurarPonto, CRITERIOS_PADRAO, lerLinhas } from './ponto';
import { apurarVerbas } from './verbas';

const semPedidos = () => ({ ...calculoExemplo(), pedidos: [] });
const TODAS = new Set(VERBAS_DO_PONTO.map((v) => v.id));

describe('cartão de ponto no cálculo', () => {
  const { dias } = lerLinhas([['04/03/2024 08:00 12:00 13:00 19:00'], ['05/03/2024 08:00 12:00 13:00 18:00'], ['01/04/2024 08:00 12:00 13:00 18:00']]);
  const { meses } = apurarPonto(dias, CRITERIOS_PADRAO);

  it('cria a verba com as horas de cada mês', () => {
    const c = aplicarPonto(semPedidos(), meses, TODAS, false);
    expect(c.pedidos).toHaveLength(1);
    expect(c.pedidos[0]).toMatchObject({ tipo: 'HORAS_EXTRAS', percentual: 50, horas: 0, horasPorMes: { '2024-03': 3, '2024-04': 1 } });
    const he = apurarVerbas(c).verbas.find((v) => v.id === 'ponto-50')!;
    // 2.400 ÷ 220 × 1,5 × 3
    expect(he.ocorrencias).toEqual([{ ym: '2024-03', devido: 49.09, pago: 0 }, { ym: '2024-04', devido: 16.36, pago: 0 }]);
  });
  it('usa a média nos meses sem cartão e não repete a verba na segunda leitura', () => {
    const c = aplicarPonto(aplicarPonto(semPedidos(), meses, TODAS, false), meses, TODAS, true);
    expect(c.pedidos.map((p) => [p.id, p.horas])).toEqual([['ponto-50', 2]]);
  });
});

describe('contracheques no cálculo', () => {
  const holerite = (mes: string, salario: string, he: string) =>
    lerContracheque([[`Referência ${mes}`], ['001', 'SALARIO', '30,00', salario], ['050', 'HORAS EXTRAS 50%', '2,00', he]])!;
  const lidos = [holerite('04/2024', '2.500,00', '20,00'), holerite('02/2024', '2.400,00', '10,00'), holerite('03/2024', '2.400,00', '10,00')];

  it('monta as faixas de salário e as horas pagas', () => {
    expect(faixasSalariais(lidos)).toEqual([{ desde: '2024-02', valor: 2400 }, { desde: '2024-04', valor: 2500 }]);
    expect(pagasPorMes(lidos)).toEqual({ '2024-02': 10, '2024-03': 10, '2024-04': 20 });
  });
  it('abate o pago da parcela e dos reflexos', () => {
    const antes = calculoExemplo();
    const depois = aplicarContracheques(antes, lidos, false, true);
    const total = (c: typeof antes, sufixo: string) =>
      apurarVerbas(c).verbas.filter((v) => v.id.endsWith(sufixo) && v.id.startsWith(antes.pedidos[0].id)).flatMap((v) => v.ocorrencias).reduce((t, o) => t + o.devido - o.pago, 0);
    const id = antes.pedidos[0].id;
    expect(total(antes, id) - total(depois, id)).toBeCloseTo(40);
    expect(total(depois, '-dsr')).toBeLessThan(total(antes, '-dsr'));
  });
});

describe('leitura do .PJC', () => {
  const c = calculoExemplo();
  c.contrato.liquidacao = '2026-11-30';
  const { verbas } = apurarVerbas(c);

  it('recupera contrato e valores do arquivo exportado', async () => {
    const { dados } = gerarPjc(c, verbas, '2026-12-25');
    const { calc } = await lerPjc(new Blob([dados]));
    expect(calc.contrato).toMatchObject({ reclamante: 'Reclamante de exemplo', municipio: 1389, admissao: '2020-02-03', demissao: '2024-05-17', ajuizamento: '2024-06-20', divisor: 220 });
    calc.contrato.liquidacao = '2026-11-30';
    const lidas = apurarVerbas(calc);
    expect(lidas.erros).toEqual([]);
    const soma = (vs: typeof verbas) => vs.flatMap((v) => v.ocorrencias).reduce((t, o) => t + o.devido - o.pago, 0);
    expect(lidas.verbas).toHaveLength(verbas.length);
    expect(soma(lidas.verbas)).toBeCloseTo(soma(verbas), 2);
    expect(lidas.verbas.filter((v) => v.caracteristica === 'DECIMO_TERCEIRO_SALARIO')).toHaveLength(verbas.filter((v) => v.caracteristica === 'DECIMO_TERCEIRO_SALARIO').length);
  });

  it('abre ZIP comprimido', async () => {
    const { dados } = gerarPjc(c, verbas, '2026-12-25');
    const v = new DataView(dados.buffer);
    const ini = 30 + v.getUint16(26, true);
    const xml = dados.slice(ini, ini + v.getUint32(18, true));
    const menor = new Uint8Array(await new Response(new Blob([xml]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const zip = new Uint8Array(30 + menor.length + 46 + 22);
    const z = new DataView(zip.buffer);
    z.setUint32(0, 0x04034b50, true);
    zip.set(menor, 30);
    const central = 30 + menor.length;
    z.setUint32(central, 0x02014b50, true);
    z.setUint16(central + 10, 8, true);
    z.setUint32(central + 20, menor.length, true);
    z.setUint32(central + 46, 0x06054b50, true);
    z.setUint32(central + 46 + 16, central, true);
    expect((await lerPjc(new Blob([zip]))).calc.pedidos).toHaveLength(verbas.length);
  });

  it('aceita verba de qualquer tipo, desconta o pago e pula a inativa', () => {
    const oc = (ini: number, devido: string, pago: string) =>
      `<OcorrenciaDeVerba><dataInicial>${ini}</dataInicial><devido>${devido}</devido><pago>${pago}</pago><ocorrenciaOriginal><OcorrenciaDeVerba><devido>9</devido></OcorrenciaDeVerba></ocorrenciaOriginal></OcorrenciaDeVerba>`;
    const verba = (ativo: boolean) =>
      `<Calculada><nome>HORAS &amp; EXTRAS</nome><ordem>1</ordem><ativo>${ativo}</ativo><incidenciaINSS>true</incidenciaINSS><incidenciaFGTS>true</incidenciaFGTS><ocorrencias><Set>${oc(Date.UTC(2023, 0, 1, 3), '100.50', '20.50')}</Set></ocorrencias></Calculada>`;
    const { calc } = interpretarPjc(lerXml(`<?xml version="1.0"?><Calculo><verbas><Set>${verba(true)}${verba(false)}</Set></verbas></Calculo>`));
    expect(calc.pedidos).toHaveLength(1);
    expect(calc.pedidos[0]).toMatchObject({ nome: 'HORAS & EXTRAS', salarial: true, valorPorMes: { '2023-01': 80 } });
    expect(calc.fgtsSobreVerbas).toBe(true);
  });

  it('recusa o que não é cálculo', async () => {
    await expect(lerPjc(new Blob(['qualquer coisa']))).rejects.toThrow();
    expect(() => interpretarPjc(lerXml('<Outro><a>1</a></Outro>'))).toThrow(/PJe-Calc/);
  });
});
