import { describe, expect, it } from 'vitest';
import { apurarPonto, CRITERIOS_PADRAO, lerAfd, lerLinhas, mesesAlternados, pareceAfd, sequencia, type CriteriosPonto, type DiaPonto } from './ponto';

const h = (s: string) => +s.slice(0, 2) * 60 + +s.slice(3);
const dia = (data: string, ...marcas: string[]): DiaPonto => ({ data, marcas: sequencia(marcas.map(h)) });
const apurar = (dias: DiaPonto[], c: Partial<CriteriosPonto> = {}) => apurarPonto(dias, { ...CRITERIOS_PADRAO, ...c });

describe('leitura do AFD', () => {
  const pis = '012345678901';
  const cpf = '000000000191';
  it('Portaria 1.510: marcações, nome e jornada que passa da meia-noite', () => {
    const texto = [
      '0000000011123456780001950000000000000000EMPRESA',
      `0000000025010320240800I${pis}${'FULANO DE TAL'.padEnd(52)}`,
      `0000000033040320242200${pis}`,
      `0000000043050320240200${pis}`,
      `0000000053050320240300${pis}`,
      `0000000063050320240700${pis}`,
      `0000000073050320242200${pis}`,
    ].join('\r\n');
    expect(pareceAfd(texto)).toBe(true);
    const [t] = lerAfd(texto);
    expect(t.nome).toBe('FULANO DE TAL');
    expect(t.dias).toEqual([
      { data: '2024-03-04', marcas: [1320, 1560, 1620, 1860] },
      { data: '2024-03-05', marcas: [1320] },
    ]);
  });
  it('Portaria 671: data com fuso e CPF', () => {
    const m = (n: number, hora: string) => `00000000${n}32024-03-04T${hora}:00-0300${cpf}A1B2`;
    const texto = [`00000000152024-03-01T08:00:00-0300I${cpf}${'BELTRANA'.padEnd(52)}`, m(2, '08:00'), m(3, '12:00'), m(4, '13:00'), m(5, '17:30')].join('\n');
    expect(lerAfd(texto)).toEqual([{ id: cpf, nome: 'BELTRANA', dias: [{ data: '2024-03-04', marcas: [480, 720, 780, 1050] }] }]);
  });
  it('texto comum não é AFD', () => expect(pareceAfd('04/03/2024 08:00 12:00')).toBe(false));
});

describe('leitura de linhas', () => {
  it('data completa, ignora totais e linha de emissão', () => {
    const r = lerLinhas([['Emitido em 05/04/2024 10:33'], ['04/03/2024', 'Seg', '08:00', '12:00', '13:00', '18:00', '09:00', '01:00']]);
    expect(r.dias).toEqual([{ data: '2024-03-04', marcas: [480, 720, 780, 1080] }]);
  });
  it('só o dia, com período de apuração entre dois meses', () => {
    const r = lerLinhas([['Período: 16/02/2024 a 15/03/2024'], ['16 Sex 08:00 12:00 13:00 17:00'], ['01 Sex 08:00 12:00 13:00 17:00']]);
    expect(r.dias.map((d) => d.data)).toEqual(['2024-02-16', '2024-03-01']);
  });
  it('mês por extenso e dia da semana antes do número', () => {
    const r = lerLinhas([['Cartão de ponto - Março de 2024'], ['Seg 04', '07:30', '11:30', '12:30', '17:00']]);
    expect(r.dias[0].data).toBe('2024-03-04');
  });
  it('dia com a semana depois do hífen, folga zerada, falta tracejada e totais ao lado', () => {
    const r = lerLinhas([
      ['Período: 01/10/2024 a 31/10/2024'],
      ['Dia', 'E.1', 'S.1', 'E.2', 'S.2', 'H.Extra', 'AT/SA', 'Prev. Trab.'],
      ['06-DOM', '00:00', 'FOLGA'],
      ['07-SEG', '----- ----- ----- -----', '09:00 00:00', 'FALTA'],
      ['08-TER', '06:54 11:00 12:00 19:30', '02:00', '09:00 11:36'],
      ['09-QUA', '06:54 11:00 12:00', '09:00 04:06', 'AUSÊNCIA DE BATIDA'],
    ]);
    expect(r.dias).toEqual([
      { data: '2024-10-08', marcas: [414, 660, 720, 1170] },
      { data: '2024-10-09', marcas: [414, 660, 720] },
    ]);
  });
  it('planilha com números de série e colunas identificadas', () => {
    const r = lerLinhas([['Data', 'Previsto', 'Entrada', 'Saída', 'Entrada', 'Saída', 'Total'], [45355, 0.375, 8 / 24, 0.5, 13 / 24, 18 / 24, 9 / 24]]);
    expect(r.dias).toEqual([{ data: '2024-03-04', marcas: [480, 720, 780, 1080] }]);
  });
  it('uma marcação por linha', () => {
    const r = lerLinhas([['04/03/2024 22:00'], ['05/03/2024 02:00'], ['05/03/2024 03:00'], ['05/03/2024 07:00']]);
    expect(r.dias).toEqual([{ data: '2024-03-04', marcas: [1320, 1560, 1620, 1860] }]);
  });
  it('mostra a linha com horários que não tem data reconhecida', () => {
    expect(lerLinhas([['04 08:00 12:00 13:00 17:00']]).ignoradas).toHaveLength(1);
  });
});

describe('cartão com barras, abonos e páginas repetidas', () => {
  const cartao = [
    ['Data', 'Ent1', 'Sai1', 'Ent2', 'Sai2', 'Exec | Ad.Not |Atraso | Falta', '| Abono'],
    ['04/03/2024', 'SEG', '08:12 12:00 13:00 17:00', '|', '|00:12P |', '|'],
    ['05/03/2024', 'TER', 'DESC(00:00 - 23:59)', '|', '|', '|'],
    ['06/03/2024', 'QUA', 'FALTA', '|', '|', '| 08:00P |'],
    ['07/03/2024', 'QUI', '08:00 12:00', '*', '*', 'ABONO', '|', '|', '|04:00'],
    ['08/03/2024', 'SEX', '08:00 12:00 13:00 17:00 00:30C', '|', '|', '|'],
    ['Cód.Abono', 'Descrição', 'Início', 'Fim'],
    ['003', 'BANCO DE HORAS', '12:00', '13:00'],
    ['000036', '08:00 as 17:00'],
  ];
  it('lê só as marcações', () => {
    const l = lerLinhas([...cartao, ...cartao]);
    expect(l.dias.map((d) => [d.data, d.marcas.length, d.falta])).toEqual([
      ['2024-03-04', 4, undefined],
      ['2024-03-07', 2, true],
      ['2024-03-08', 4, undefined],
    ]);
    expect(l.ignoradas).toEqual([]);
    expect(apurar(l.dias)).toMatchObject({ incompletos: 1, total: { trabalhado: 468 + 480 } });
  });
  it('fica com a versão corrigida do dia e soma os turnos em linhas separadas', () => {
    const l = lerLinhas([['04/03/2024 08:00 12:00 13:00'], ['04/03/2024 08:00 12:00 13:00 17:00'], ['05/03/2024 08:00 12:00'], ['05/03/2024 13:00 17:00']]);
    expect(l.dias.map((d) => d.marcas.length)).toEqual([4, 4]);
  });
  it('tabela toda separada por barras', () => {
    const l = lerLinhas([['Data | Entrada | Saída | Entrada | Saída | Total'], ['04/03/2024 | 08:00 | 12:00 | 13:00 | 17:00 | 08:00']]);
    expect(l.dias[0].marcas).toHaveLength(4);
  });
  it('reconhece o trabalho dia sim, dia não', () => {
    const dias = [1, 3, 5, 7, 9, 11].map((n) => dia(`2024-03-${String(n).padStart(2, '0')}`, '07:00', '12:00', '13:00', '19:00'));
    expect(mesesAlternados(dias)).toEqual(['2024-03']);
    expect(mesesAlternados(['04', '05', '06', '07', '08'].map((d) => dia(`2024-03-${d}`, '08:00', '12:00')))).toEqual([]);
  });
});

describe('apuração', () => {
  it('excedente da oitava hora, com tolerância de 10 minutos', () => {
    const r = apurar([dia('2024-03-04', '08:00', '12:00', '13:00', '18:00'), dia('2024-03-05', '08:00', '12:00', '13:00', '17:10'), dia('2024-03-06', '08:00', '12:00', '13:00', '17:11')]);
    expect(r.dias.map((d) => d.extras)).toEqual([60, 0, 11]);
  });
  it('excedente semanal sem repetir o diário', () => {
    // Segunda a sábado, 8h por dia: 48h, 4h além das 44h
    const dias = ['04', '05', '06', '07', '08', '09'].map((d) => dia(`2024-03-${d}`, '08:00', '12:00', '13:00', '17:00'));
    const r = apurar(dias);
    expect(r.total.extras).toBe(240);
    expect(r.dias[5].extras).toBe(240);
    expect(apurar(dias, { semanal: 0 }).total.extras).toBe(0);
  });
  it('limite de 42 horas desde 16/12/2026', () => {
    const dias = ['21', '22', '23', '24', '26'].map((d) => dia(`2026-12-${d}`, '08:00', '12:00', '13:00', '17:30'));
    // 8h30 por dia: 30 min diários e 40h normais, dentro das 42h; 25/12 sem trabalho
    expect(apurar(dias).total.extras).toBe(150);
    const seis = [...dias.slice(0, 4), dia('2026-12-26', '08:00', '12:00', '13:00', '17:00')];
    expect(apurar(seis, { diaria: 528 }).total.extras).toBe(0);
  });
  it('domingo e feriado a 100%, fora da semana', () => {
    const r = apurar([dia('2024-03-10', '08:00', '12:00'), dia('2024-05-01', '08:00', '12:00')]);
    expect(r.total).toMatchObject({ extras: 0, extras100: 480 });
  });
  it('noturno com hora reduzida e prorrogação', () => {
    const plantao = [dia('2024-03-04', '22:00', '02:00', '03:00', '07:00')];
    const r = apurar(plantao);
    // 7h entre 22h e 5h menos 1h de pausa = 6h, mais 2h de prorrogação = 8h reais
    expect(r.dias[0].noturno).toBeCloseTo((480 * 8) / 7);
    expect(r.dias[0].extras).toBeCloseTo(480 / 7);
    expect(apurar(plantao, { horaReduzida: false, prorrogacao: false }).dias[0].noturno).toBe(360);
  });
  it('intervalo: só o que faltou desde a reforma e a hora cheia antes dela', () => {
    expect(apurar([dia('2024-03-04', '08:00', '12:00', '12:30', '16:30')]).total.intervalo).toBe(30);
    expect(apurar([dia('2017-11-10', '08:00', '12:00', '12:30', '16:30')]).total.intervalo).toBe(60);
    expect(apurar([dia('2024-03-04', '08:00', '12:00', '12:56', '16:56')]).total.intervalo).toBe(0);
  });
  it('dia só com entrada e saída', () => {
    const d = [dia('2024-03-04', '08:00', '17:00')];
    expect(apurar(d).total).toMatchObject({ extras: 0, intervalo: 0 });
    expect(apurar(d, { semMarcaDeIntervalo: 'nao_houve' }).total).toMatchObject({ extras: 60, intervalo: 60 });
  });
  it('onze horas entre jornadas', () => {
    const r = apurar([dia('2024-03-04', '13:00', '17:00', '18:00', '22:00'), dia('2024-03-05', '07:00', '11:00', '12:00', '16:00')]);
    expect(r.dias[1].entreJornadas).toBe(120);
  });
  it('dia incompleto fica fora, e o fechamento desloca o mês', () => {
    const r = apurar([dia('2024-03-04', '08:00', '12:00', '13:00'), dia('2024-03-18', '08:00', '12:00', '13:00', '18:00')], { fechamento: 15 });
    expect(r.incompletos).toBe(1);
    expect(r.meses.map((m) => [m.ym, m.extras])).toEqual([['2024-03', 0], ['2024-04', 60]]);
  });
});
