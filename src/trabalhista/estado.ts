import { calculoVazio, novoPedido } from './padrao';
import type { CalculoTrabalhista } from './types';

const CHAVE = 'calc_jur_trabalhista';

/** Lê uma cópia salva; campos que faltarem recebem o valor padrão. */
export function lerCopia(texto: string): CalculoTrabalhista {
  const j = JSON.parse(texto);
  if (j?.versao !== 1 || !j.contrato || !Array.isArray(j.contrato.salarios) || !Array.isArray(j.pedidos)) {
    throw new Error('O arquivo não é uma cópia de cálculo trabalhista.');
  }
  const base = calculoVazio();
  return {
    versao: 1,
    contrato: { ...base.contrato, ...j.contrato },
    rescisorias: { ...base.rescisorias, ...j.rescisorias, incluir: { ...base.rescisorias.incluir, ...j.rescisorias?.incluir } },
    pedidos: j.pedidos.map((p: Parameters<typeof novoPedido>[1] & { tipo: Parameters<typeof novoPedido>[0] }) => novoPedido(p.tipo, p)),
    fgtsSobreVerbas: j.fgtsSobreVerbas !== false,
    taxaLegal: j.taxaLegal === 'BCB' ? 'BCB' : 'PJECALC',
    repouso: j.repouso === 'CALENDARIO' ? 'CALENDARIO' : 'PORTARIA',
    ...(j.fazendaPublica === true ? { fazendaPublica: true } : {}),
  };
}

export function carregar(): CalculoTrabalhista {
  try {
    const salvo = localStorage.getItem(CHAVE);
    if (salvo) return lerCopia(salvo);
  } catch {
    // Sem armazenamento ou cópia corrompida: começa em branco
  }
  return calculoVazio();
}

export function gravar(c: CalculoTrabalhista): void {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(c));
  } catch {
    // Sem armazenamento: o cálculo continua na tela
  }
}
