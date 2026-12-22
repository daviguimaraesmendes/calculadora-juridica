import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { generateBatchSeries, parseSpreadsheetPaste } from './batchParser';
import { autoDetectMapping, extractFromLines, extractRows, readImportFile } from './importers';
import { createInitialState, normalizeState, stripIdentity } from './state';
import { splitName } from './exporters';
import { maskPersonalData } from './aiExtraction';
import { parseMoney } from '../utils/parse';

const read = async (name: string, content: string | Uint8Array<ArrayBuffer> | ArrayBuffer) => {
  const src = await readImportFile(new File([content], name));
  const rows = src.tables[0].rows;
  return extractRows(rows, autoDetectMapping(rows), { valueKind: 'MONEY', skipTotals: true }).rows.map((r) => [r.date, r.value, r.description]);
};

describe('arquivo CSV no padrão brasileiro', () => {
  it('dia e mês não se invertem e o milhar não vira decimal', async () => {
    expect(await read('a.csv', 'Data;Descrição;Valor\n10/01/2023;Condomínio;1.234,56\n25/02/2023;Multa;1.500\n05/03/2023;Juros;0,75')).toEqual([
      ['2023-01-10', 1234.56, 'Condomínio'],
      ['2023-02-25', 1500, 'Multa'],
      ['2023-03-05', 0.75, 'Juros'],
    ]);
  });
  it('separado por vírgula, com valores entre aspas', async () => {
    expect(await read('b.csv', 'Data,Valor,Descrição\n10/01/2023,"1.234,56",aluguel\n25/02/2023,1500.50,outro')).toEqual([
      ['2023-01-10', 1234.56, 'aluguel'],
      ['2023-02-25', 1500.5, 'outro'],
    ]);
  });
  it('arquivo em Windows-1252 mantém os acentos', async () => {
    const bytes = new Uint8Array(Array.from('Data;Descrição;Valor\n10/01/2023;Condomínio;1,00', (c) => c.charCodeAt(0)));
    expect(await read('c.csv', bytes)).toEqual([['2023-01-10', 1, 'Condomínio']]);
  });
  it('planilha .xlsx com datas nativas', async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Data', 'Valor'], [new Date(2023, 0, 10), 1234.56]]), 'x');
    expect(await read('d.xlsx', XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))).toEqual([['2023-01-10', 1234.56, '']]);
  });
});

describe('colar linhas', () => {
  const p = (t: string) => {
    const r = parseSpreadsheetPaste(t, 'PRINCIPAL');
    return { rows: r.rows.map((x) => [x.date, x.amount, x.description, x.category]), errors: r.errors };
  };
  it('vírgula como separador não corta os centavos', () => {
    expect(p('01/01/2023, R$ 1.234,56, aluguel\n02/2023,1.234,56\n03/2023 1.234,56 condomínio de março').rows).toEqual([
      ['2023-01-01', 1234.56, 'aluguel', 'PRINCIPAL'],
      ['2023-02-01', 1234.56, 'Parcela 02/2023', 'PRINCIPAL'],
      ['2023-03-01', 1234.56, 'condomínio de março', 'PRINCIPAL'],
    ]);
  });
  it('formato internacional, aspas, negativo e mês por extenso', () => {
    expect(p('01/01/2023,"1,234.56",x\n2023-02-01,1500.50,y\njan/2024 -200,00\n05/01/2024;(300,00);z').rows).toEqual([
      ['2023-01-01', 1234.56, 'x', 'PRINCIPAL'],
      ['2023-02-01', 1500.5, 'y', 'PRINCIPAL'],
      ['2024-01-01', 200, 'Parcela 01/2024', 'ABATIMENTO'],
      ['2024-01-05', 300, 'z', 'ABATIMENTO'],
    ]);
  });
  it('cabeçalho é ignorado e linha ilegível é apontada', () => {
    expect(p('Data, Valor, Descrição\n01/01/2023\t10,00').errors).toEqual([]);
    expect(p('32/01/2023;10,00').errors).toHaveLength(1);
  });
});

describe('série periódica', () => {
  const gen = (startDate: string, endDate: string, frequencyMonths = 1) =>
    generateBatchSeries({
      startDate, endDate, frequencyMonths, amount: 100, descriptionTemplate: 'P {N}', category: 'PRINCIPAL',
      regimeId: 'r', includeThirteenth: true, annualAdjustmentPercent: 10,
    });
  it('13º não sai antes da data inicial', () => {
    expect(gen('2023-12-26', '2024-01-26').map((p) => p.date)).toEqual(['2023-12-26', '2024-01-26']);
  });
  it('13º sai uma vez por ano em qualquer periodicidade, com o valor vigente em dezembro', () => {
    const ps = gen('2022-01-10', '2023-12-31', 3).filter((p) => p.description.startsWith('13º'));
    expect(ps.map((p) => [p.date, p.amount])).toEqual([['2022-12-20', 100], ['2023-12-20', 110]]);
  });
});

it('valores com três casas decimais não viram milhar', () => {
  expect(parseMoney('0.125')).toBe(0.125);
  expect(parseMoney('1234.567')).toBe(1234.567);
  expect(parseMoney('1.500')).toBe(1500);
  expect(parseMoney('1.234.567')).toBe(1234567);
});

it('PDF linha a linha lê percentuais de séries', () => {
  const r = extractFromLines(['01/2024 0,42%', '02/2024  -0,13', 'mar/2024 0,1625 %'], { valueOrdinal: 1, skipTotals: true, valueKind: 'PERCENT' });
  expect(r.rows.map((x) => [x.date.slice(0, 7), x.value])).toEqual([['2024-01', 0.42], ['2024-02', -0.13], ['2024-03', 0.1625]]);
});

describe('dados pessoais', () => {
  it('CNPJ numérico e alfanumérico são ocultados', () => {
    expect(maskPersonalData('12.345.678/0001-90 e 12.ABC.345/01DE-35')).toBe('[CNPJ] e [CNPJ]');
  });
  it('nome no rateio de honorários some no modo sem partes', () => {
    const st = createInitialState();
    st.fees[0].splits[0].partyName = 'Fulano de Tal';
    expect(splitName(st.fees[0].splits[0], { ...st.exportOptions, showParties: false })).toBe('Executado');
    expect(JSON.stringify(stripIdentity(st, { responsible: false, parties: true, process: false }))).not.toContain('Fulano');
  });
  it('arquivo com itens incompletos é aberto sem quebrar', () => {
    const st = normalizeState({
      caseInfo: { parties: [null, { name: 'A' }] },
      parcels: [{ amount: '10', category: 'XYZ' }, { amount: 5, date: '2024-01-01' }],
      fines: [null],
      fees: [{ splits: [null] }],
    });
    expect(st.parcels.map((p) => p.category)).toEqual(['PRINCIPAL', 'PRINCIPAL']);
    expect(new Set(st.parcels.map((p) => p.id)).size).toBe(2);
    expect(st.caseInfo.parties).toHaveLength(1);
    expect(st.fines).toHaveLength(0);
  });
});
