import { describe, expect, it } from 'vitest';
import { interpretarPjc, lerXml } from './pjcLeitura';
import { creditoDoPjc, devedorProvavel, guardarParaCreditos, haPjcParaCreditos, parcelasDoPjc, retirarParaCreditos } from './pjcPassagem';

const ocorrencia = (ms: number, devido: number) => `<OcorrenciaDeVerba><dataInicial>${ms}</dataInicial><devido>${devido}</devido><pago>0</pago><ativo>true</ativo></OcorrenciaDeVerba>`;
const arquivo = (juros: string) =>
  interpretarPjc(
    lerXml(
      `<Calculo><dataAjuizamento>${Date.UTC(2022, 0, 10, 3)}</dataAjuizamento><dataDeLiquidacao>${Date.UTC(2026, 9, 31, 3)}</dataDeLiquidacao>` +
        `<processo><Processo><reclamante><Reclamante><nome>Pessoa Fictícia</nome></Reclamante></reclamante><reclamado><Reclamado><nome>Município de Exemplo</nome></Reclamado></reclamado></Processo></processo>` +
        `<verbas><Set><Informada><nome>DIFERENÇA</nome><ativo>true</ativo><ordem>1</ordem><incidenciaINSS>true</incidenciaINSS><caracteristica>COMUM</caracteristica>` +
        `<ocorrencias><Set>${ocorrencia(Date.UTC(2021, 11, 1, 3), 100)}${ocorrencia(Date.UTC(2022, 0, 1, 3), 200)}</Set></ocorrencias></Informada></Set></verbas>` +
        `<parametrosDeAtualizacao><ParametrosDeAtualizacao><indiceTrabalhista>X</indiceTrabalhista><juros>${juros}</juros></ParametrosDeAtualizacao></parametrosDeAtualizacao></Calculo>`,
    ),
  ).calc;

it('respeita a opção de zerar o mês pago a maior', () => {
  const ler = (zera: boolean) =>
    interpretarPjc(
      lerXml(
        `<Calculo><verbas><Set><Informada><nome>DIFERENÇA</nome><ativo>true</ativo><ordem>1</ordem><zeraValorNegativo>${zera}</zeraValorNegativo><caracteristica>COMUM</caracteristica>` +
          `<ocorrencias><Set>${ocorrencia(Date.UTC(2021, 11, 1, 3), 100)}${ocorrencia(Date.UTC(2022, 0, 1, 3), 200).replace('<pago>0', '<pago>250')}</Set></ocorrencias></Informada></Set></verbas></Calculo>`,
      ),
    ).calc.pedidos[0].valorPorMes;
  expect(ler(true)).toEqual({ '2021-12': 100 });
  expect(ler(false)).toEqual({ '2021-12': 100, '2022-01': -50 });
});

describe('.PJC contra a Fazenda Pública', () => {
  const calc = arquivo('FAZENDA_PUBLICA');
  it('reconhece o critério do arquivo', () => {
    expect(calc.fazendaPublica).toBe(true);
    expect(arquivo('PADRAO').fazendaPublica).toBeUndefined();
  });
  it('leva cada verba e mês, com vencimento no mês seguinte', () => {
    expect(parcelasDoPjc(calc)).toEqual([
      { descricao: 'DIFERENÇA (12/2021)', data: '2022-01-01', valor: 100 },
      { descricao: 'DIFERENÇA (01/2022)', data: '2022-02-01', valor: 200 },
    ]);
    const c = creditoDoPjc(calc);
    expect(c.parcels).toHaveLength(2);
    expect(c.caseInfo).toMatchObject({ baseDate: '2026-10-31', filingDate: '2022-01-10' });
    expect(c.regimes[0]).toMatchObject({ includeEndMonth: true, defaultInterestStart: 'AJUIZAMENTO' });
    expect(c.parcels.every((p) => p.regimeId === c.defaultRegimeId)).toBe(true);
  });
  it('supõe o ente pelo nome', () => {
    expect(['União Federal', 'INSS', 'Distrito Federal', 'Município de Exemplo'].map(devedorProvavel)).toEqual(['UNIAO', 'UNIAO', 'ESTADO_MUNICIPIO', 'ESTADO_MUNICIPIO']);
  });
  it('é retirado uma única vez', () => {
    const m = new Map<string, string>();
    const loja = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    guardarParaCreditos(loja, calc);
    expect(haPjcParaCreditos(loja)).toBe(true);
    expect(retirarParaCreditos(loja)?.pedidos).toHaveLength(1);
    expect(retirarParaCreditos(loja)).toBeNull();
  });
});
