import type { Resultado } from './resultado';
import { CRITERIOS_REPOUSO } from './RepousoEscolha';
import { FONTES } from './TaxaLegalEscolha';
import type { CalculoTrabalhista } from './types';

export function baixar(nome: string, dados: BlobPart, tipo: string) {
  const url = URL.createObjectURL(new Blob([dados], { type: tipo }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportarExcel(calc: CalculoTrabalhista, r: Resultado): Promise<void> {
  const XLSX = await import('xlsx');
  const pct = (v: number) => `${v.toLocaleString('pt-BR', { minimumFractionDigits: 6 })}%`;
  const br = (iso: string) => iso.split('-').reverse().join('/');
  const resumo = [
    ['Verba', 'Memória', 'Nominal', 'Corrigido', 'Juros', 'Total'],
    ...r.verbas.map((v) => [v.nome, v.memoria, v.nominal, v.corrigido, v.juros, v.total]),
    ['Total', `Atualizado até ${br(calc.contrato.liquidacao)}`, r.nominal, r.corrigido, r.juros, r.total],
    ...(r.repouso ? [[], ['Repouso semanal desde 16/12/2026', CRITERIOS_REPOUSO[calc.repouso]]] : []),
    ...(r.divergencia
      ? [
          [],
          ['Taxa Legal usada', FONTES[calc.taxaLegal]],
          ...r.divergencia.meses.map((m) => [`Taxa Legal de ${br(m.ym)}`, `Banco Central: ${pct(m.bcb)}; PJe-Calc: ${pct(m.pjecalc)}`]),
        ]
      : []),
  ];
  const mensal = [
    ['Verba', 'Mês', 'Devido', 'Pago', 'Diferença', 'Fator', 'Corrigido', 'Juros (%)', 'Juros', 'Total'],
    ...r.verbas.flatMap((v) =>
      v.ocorrencias.map((o) => [v.nome, br(o.ym), o.devido, o.pago, o.diferenca, o.fator, o.corrigido, o.taxa, o.juros, o.corrigido + o.juros])
    ),
  ];
  const wb = XLSX.utils.book_new();
  for (const [nome, linhas] of [['Resumo', resumo], ['Mês a mês', mensal]] as const) {
    const ws = XLSX.utils.aoa_to_sheet(linhas);
    ws['!cols'] = linhas[0].map((_, i) => ({ wch: i === 0 ? 48 : nome === 'Resumo' && i === 1 ? 60 : 14 }));
    for (const k of Object.keys(ws)) {
      if (k.startsWith('!') || ws[k].t !== 'n') continue;
      ws[k].z = nome === 'Mês a mês' && k.startsWith('F') ? '0.000000000' : nome === 'Mês a mês' && k.startsWith('H') ? '0.0000' : '#,##0.00';
    }
    XLSX.utils.book_append_sheet(wb, ws, nome);
  }
  XLSX.writeFile(wb, 'calculo-trabalhista.xlsx', { compression: true });
}
