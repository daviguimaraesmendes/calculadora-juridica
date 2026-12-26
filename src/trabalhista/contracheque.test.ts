import { describe, expect, it } from 'vitest';
import { horasExtrasPagas, lerContracheque, somar } from './contracheque';

const PAGINA = [
  ['EMPRESA FICTÍCIA LTDA', 'CNPJ: 00.000.000/0001-00', 'Folha Mensal', 'Março de 2026'],
  ['Código', 'Descrição', 'Referência', 'Vencimentos', 'Descontos'],
  ['1', 'SALÁRIO', '30,00', '3.000,00'],
  ['150', 'HORAS EXTRAS 50%', '10,00', '214,29'],
  ['250', 'REFLEXO HORAS EXTRAS DSR', '35,71'],
  ['998', 'I.N.S.S.', '9,01', '281,71'],
  ['104', 'VALE TRANSPORTE', '6,00', '180,00'],
  ['Total de Vencimentos', '3.250,00', 'Total de Descontos', '461,71'],
  ['Valor Líquido', '2.788,29'],
  ['Salário Base', '3.000,00', 'Sal. Contr. INSS', '3.250,00', 'F.G.T.S do Mês', '260,00'],
];

describe('contracheque', () => {
  it('lê rubricas, totais e competência', () => {
    const c = lerContracheque(PAGINA)!;
    expect(c).toMatchObject({ competencia: '2026-03', salarioBase: 3000, vencimentos: 3250, descontos: 461.71, liquido: 2788.29, confere: true });
    expect(c.rubricas.map((r) => [r.nome, r.valor, r.tipo])).toEqual([
      ['SALÁRIO', 3000, 'vencimento'],
      ['HORAS EXTRAS 50%', 214.29, 'vencimento'],
      ['REFLEXO HORAS EXTRAS DSR', 35.71, 'vencimento'],
      ['I.N.S.S.', 281.71, 'desconto'],
      ['VALE TRANSPORTE', 180, 'desconto'],
    ]);
    expect(horasExtrasPagas(c)).toBe(214.29);
    expect(somar(c.rubricas).liquido).toBe(2788.29);
  });
  it('não soma a segunda via', () => {
    expect(lerContracheque([...PAGINA, ...PAGINA])!.rubricas).toHaveLength(5);
  });
  it('totais na linha de baixo e aviso quando não batem', () => {
    const c = lerContracheque([['001 Salário base', '30,00', '2.000,00'], ['Total Vencimentos', 'Total Descontos'], ['2.100,00', '150,00']])!;
    expect(c).toMatchObject({ vencimentos: 2100, descontos: 150, confere: false });
  });
  it('mês sem barra e totais em blocos de rótulos', () => {
    const c = lerContracheque([
      ['Razão Social: EMPRESA FICTÍCIA LTDA', 'Mês/Ano'],
      ['CNPJ: 00.000.000/0001-00', '032026'],
      ['0002', 'DIAS TRABALHADOS', '30', '2.000,00'],
      ['0003', 'DESC. INSS', '9', '150,00'],
      ['Base FGTS', 'Base IR', 'Total Proventos', 'Total Descontos'],
      ['1.900,00', '1.850,00', '2.000,00', '150,00'],
      ['FGTS', 'Salário Contribuição', 'Valor Liquido'],
      ['152,00', '1.900,00', '1.850,00'],
    ])!;
    expect(c).toMatchObject({ competencia: '2026-03', vencimentos: 2000, descontos: 150, liquido: 1850, confere: true });
  });
  it('linha "Totais" com as duas colunas e salário-base na própria rubrica', () => {
    const c = lerContracheque([
      ['001', 'SALARIO BASE', '30,00', '3.500,00'],
      ['901', 'INSS', '12,00', '337,50'],
      ['TOTAIS', '3.500,00', '337,50'],
    ])!;
    expect(c).toMatchObject({ salarioBase: 3500, vencimentos: 3500, descontos: 337.5, confere: true });
    expect(c.rubricas).toHaveLength(2);
  });
  it('contracheque público: sinal depois do valor e cabeçalho com valor', () => {
    const c = lerContracheque([
      ['MATRÍCULA', 'DATA REF'], ['000000-0', '11/2020'],
      ['NOME DO SERVIDOR', 'VALOR PATRONAL'], ['PESSOA FICTICIA', '700,00'],
      ['101', 'VENCIMENTO/SALARIO/PROVENTO', '5.000,00 +'], ['346', 'GRATIFICACAO POR TITULACAO', '500,00 +'],
      ['662', 'REM MAXIMA', '300,00 -'], ['820', 'DESCONTO PREVIDENCIA', '700,00 -'],
      ['TOTAL VANTAGENS', 'TOTAL DESCONTOS', 'TOTAL RECEBER'], ['5.500,00', '1.000,00', '4.500,00'],
    ])!;
    expect(c).toMatchObject({ competencia: '2020-11', salarioBase: 5000, vencimentos: 5500, descontos: 1000, liquido: 4500, confere: true });
    expect(c.rubricas.map((r) => r.tipo)).toEqual(['vencimento', 'vencimento', 'desconto', 'desconto']);
  });
  it('documento sem rubricas', () => expect(lerContracheque([['Relatório qualquer']])).toBeNull());
});
