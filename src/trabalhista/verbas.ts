/** Transforma os dados do contrato e os pedidos em verbas com valores mês a mês, sem atualização. */
import { salarioMinimo } from './salarioMinimo';
import {
  diaDaSemana,
  diaDe,
  diasDentro,
  diasNoMes,
  ehFeriadoNacional,
  fimDoMes,
  maior,
  menor,
  meses,
  somaAnos,
  somaDias,
  somaMeses,
  ymDe,
} from './datas';
import type { CalculoTrabalhista, Contrato, Ocorrencia, Pedido, RescisoriaId, TipoPedido, Verba } from './types';

export const cent = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

/** Códigos da tabela de assuntos do CNJ que acompanha o PJe-Calc. */
const ASSUNTO: Record<TipoPedido, number> = {
  HORAS_EXTRAS: 2086,
  INTERVALO: 2140,
  ADICIONAL_NOTURNO: 1663,
  INSALUBRIDADE: 1666,
  PERICULOSIDADE: 1681,
  DIFERENCA_SALARIAL: 2458,
  FGTS_NAO_DEPOSITADO: 2029,
  MENSAL: 2581,
  UNICA: 2581,
};

const INICIO_DSR_OJ394 = '2023-03';
const REFORMA = '2017-11-11';

export interface ResultadoVerbas {
  verbas: Verba[];
  /** Impedem o cálculo */
  erros: string[];
  avisos: string[];
  prescricao: string;
  /** Há reflexo de horas no repouso desde a EC nº 141/2026: os dois critérios dão valores diferentes */
  escolheRepouso: boolean;
}

export function salarioEm(c: Contrato, ym: string): number {
  const ordenados = c.salarios.filter((s) => s.valor > 0).sort((a, b) => a.desde.localeCompare(b.desde));
  return (ordenados.findLast((s) => s.desde <= ym) ?? ordenados[0])?.valor ?? 0;
}

/** Fim do período que pode gerar parcelas: o contrato encerrado ou, no ativo, a data da liquidação. */
export const fimContrato = (c: Contrato) => (c.motivo === 'ATIVO' ? c.liquidacao : c.demissao);

export function dataPrescricao(c: Contrato): string {
  if (!c.aplicarPrescricao || !c.ajuizamento) return '';
  return c.prescricaoInformada || somaAnos(c.ajuizamento, -5);
}

/** Lei nº 12.506/2011: 30 dias e mais 3 por ano completo, até 90. */
export function diasAviso(c: Contrato): number {
  let anos = 0;
  while (anos < 20 && somaDias(somaAnos(c.admissao, anos + 1), -1) <= c.demissao) anos++;
  return 30 + 3 * anos;
}

const temAviso = (c: Contrato) =>
  c.avisoIndenizado && ['SEM_JUSTA_CAUSA', 'RESCISAO_INDIRETA', 'ACORDO'].includes(c.motivo);

/** Fim do contrato com a projeção do aviso indenizado (art. 487, § 1º, da CLT). */
export const fimProjetado = (c: Contrato) => (temAviso(c) ? somaDias(c.demissao, diasAviso(c)) : c.demissao);

export function percentualMultaFgts(c: Contrato): number {
  if (c.motivo === 'SEM_JUSTA_CAUSA' || c.motivo === 'RESCISAO_INDIRETA') return 40;
  return c.motivo === 'ACORDO' ? 20 : 0;
}

/** Avos do 13º no ano: meses com 15 dias ou mais de contrato. */
export function avos13(ano: number, inicio: string, fim: string): number {
  return meses(`${ano}-01`, `${ano}-12`).filter((m) => diasDentro(m, inicio, fim) >= 15).length;
}

/** Avos de férias desde o início do período aquisitivo: meses completos e fração superior a 14 dias. */
export function avosFerias(inicio: string, fim: string): number {
  let n = 0;
  const mesSeguinte = (k: number) => {
    const ym = somaMeses(ymDe(inicio), k);
    return `${ym}-${String(Math.min(diaDe(inicio), diasNoMes(ym))).padStart(2, '0')}`;
  };
  while (n < 12 && somaDias(mesSeguinte(n + 1), -1) <= fim) n++;
  if (n < 12) {
    let dias = 0;
    for (let d = mesSeguinte(n); d <= fim; d = somaDias(d, 1)) dias++;
    if (dias > 14) n++;
  }
  return n;
}

/**
 * EC nº 141/2026, art. 6º: 42 horas em 16/12/2026 e 40 em 16/12/2027, com dois repousos por semana. Os divisores
 * estão no Decreto nº 13.173/2026, art. 5º, que preserva o menor.
 */
const FASES_EC141 = [
  { desde: '2026-12-16', divisor: 210 },
  { desde: '2027-12-16', divisor: 200 },
];
export const INICIO_EC141 = FASES_EC141[0].desde;

/** Divisor na data: o do contrato ou o da EC nº 141/2026, se menor. */
export function divisorEm(c: Pick<Contrato, 'divisor' | 'ec141'>, data: string): number {
  const fase = c.ec141 ? FASES_EC141.filter((f) => f.desde <= data).at(-1) : undefined;
  return Math.min(c.divisor, fase?.divisor ?? Infinity);
}

/** Trechos do mês, dentro da janela, em que o divisor e o repouso não mudam. O peso é a fração dos dias. */
function trechos(c: Contrato, ym: string, j: Janela): { de: string; ate: string; peso: number; divisor: number; dois: boolean }[] {
  const de = maior(`${ym}-01`, j.de);
  const ate = menor(fimDoMes(ym), j.ate);
  const cortes = c.ec141 ? FASES_EC141.map((f) => f.desde).filter((d) => d > de && d <= ate) : [];
  const total = diasDentro(ym, de, ate);
  return [de, ...cortes].map((inicio, i) => {
    const fim = cortes[i] ? somaDias(cortes[i], -1) : ate;
    return { de: inicio, ate: fim, peso: diasDentro(ym, inicio, fim) / total, divisor: divisorEm(c, inicio), dois: c.ec141 && inicio >= INICIO_EC141 };
  });
}

/** Repousos e feriados nacionais sobre dias úteis no intervalo. Com um repouso, o sábado é dia útil. */
export function fatorDsr(de: string, ate: string, doisRepousos = false): number {
  let repousos = 0;
  let total = 0;
  for (let d = de; d <= ate; d = somaDias(d, 1)) {
    total++;
    const semana = diaDaSemana(d);
    if (semana === 0 || (doisRepousos && semana === 6) || ehFeriadoNacional(d)) repousos++;
  }
  return total > repousos ? repousos / (total - repousos) : 0;
}

interface Janela {
  de: string;
  ate: string;
}

/** As verbas trazidas de um .PJC já têm valor; as demais e as rescisórias partem do salário. */
const precisaDoSalario = (calc: CalculoTrabalhista) =>
  !calc.pedidos.length || (calc.contrato.motivo !== 'ATIVO' && calc.rescisorias.ativo) || calc.pedidos.some((p) => !p.valorPorMes);

export function validar(calc: CalculoTrabalhista): string[] {
  const c = calc.contrato;
  const e: string[] = [];
  if (!c.admissao) e.push('Informe a data de admissão.');
  if (c.motivo !== 'ATIVO' && !c.demissao) e.push('Informe a data de saída ou marque o contrato como ativo.');
  if (!c.ajuizamento) e.push('Informe a data de ajuizamento.');
  if (!c.liquidacao) e.push('Informe a data da liquidação.');
  if (precisaDoSalario(calc) && !c.salarios.some((s) => s.valor > 0)) e.push('Informe o salário.');
  if (e.length) return e;
  if (c.motivo !== 'ATIVO' && c.demissao < c.admissao) e.push('A data de saída é anterior à admissão.');
  if (c.ajuizamento < c.admissao) e.push('O ajuizamento é anterior à admissão.');
  if (c.liquidacao < '2024-09-01') e.push('A liquidação precisa ser posterior a 31/08/2024.');
  if (c.liquidacao < c.ajuizamento) e.push('A liquidação é anterior ao ajuizamento.');
  if (c.motivo !== 'ATIVO' && c.liquidacao < c.demissao) e.push('A liquidação é anterior à saída.');
  if (!(c.divisor > 0)) e.push('Informe o divisor de horas.');
  if (e.length) return e;
  for (const p of calc.pedidos) {
    const de = p.tipo === 'UNICA' ? p.de : p.de || c.admissao;
    const ate = p.tipo === 'UNICA' ? p.de : p.ate || fimContrato(c);
    if (p.tipo === 'UNICA' && !p.de) e.push(`${p.nome}: informe a data do vencimento.`);
    else if (ate < de) e.push(`${p.nome}: o fim do período é anterior ao início.`);
    else if (de < c.admissao || ate > fimContrato(c)) e.push(`${p.nome}: o período sai das datas do contrato.`);
  }
  return e;
}

export function apurarVerbas(calc: CalculoTrabalhista): ResultadoVerbas {
  const c = calc.contrato;
  const erros = validar(calc);
  const avisos: string[] = [];
  const prescricao = dataPrescricao(c);
  if (erros.length) return { verbas: [], erros, avisos, prescricao, escolheRepouso: false };

  const verbas: Verba[] = [];
  const fim = fimContrato(c);
  const encerrado = c.motivo !== 'ATIVO';
  const inicio = prescricao ? maior(c.admissao, prescricao) : c.admissao;
  const pctMulta = percentualMultaFgts(c);
  const ymSaida = ymDe(fim);

  const incluir = (v: Omit<Verba, 'ocorrencias'>, oc: Ocorrencia[]) => {
    const ocorrencias = oc
      .map((o) => ({ ...o, devido: cent(o.devido), pago: cent(o.pago) }))
      .filter((o) => o.devido !== 0 || o.pago !== 0);
    if (ocorrencias.length) verbas.push({ ...v, ocorrencias });
    return ocorrencias;
  };

  const janela = (p: Pedido): Janela => ({ de: maior(p.de || c.admissao, inicio), ate: menor(p.ate || fim, fim) });
  const proporcao = (ym: string, j: Janela) => {
    const dias = diasDentro(ym, j.de, j.ate);
    return dias === diasNoMes(ym) ? 1 : Math.min(dias, 30) / 30;
  };
  const mensal = (j: Janela, valor: (ym: string, prop: number) => number): Ocorrencia[] =>
    j.de > j.ate
      ? []
      : meses(ymDe(j.de), ymDe(j.ate)).map((ym) => ({ ym, devido: valor(ym, proporcao(ym, j)), pago: 0 }));

  /** Base salarial do FGTS por mês e a parte que fica fora da multa (aviso projetado, OJ 42, II, da SDI-1). */
  const baseFgts = new Map<string, number>();
  const baseSemMulta = new Map<string, number>();
  const somarFgts = (oc: Ocorrencia[], comMulta = true) => {
    for (const o of oc) {
      const mapa = comMulta ? baseFgts : baseSemMulta;
      mapa.set(o.ym, (mapa.get(o.ym) ?? 0) + o.devido - o.pago);
    }
  };

  // ---- Pedidos mensais ------------------------------------------------------------------
  const adicionalPericulosidade = (p: Pedido, ym: string) => (salarioEm(c, ym) * p.percentual) / 100;
  const adicionalInsalubridade = (p: Pedido, ym: string) => {
    const base = p.base || salarioMinimo(ym);
    if (base === null) avisos.push(`${p.nome}: sem salário mínimo oficial para ${ym.slice(5)}/${ym.slice(0, 4)}.`);
    return ((base ?? 0) * p.percentual) / 100;
  };
  const integrantes = calc.pedidos.filter(
    (p) => p.integraHora && (p.tipo === 'INSALUBRIDADE' || p.tipo === 'PERICULOSIDADE' || p.tipo === 'DIFERENCA_SALARIAL')
  );
  /** Súmula 264 do TST: o adicional pedido e a diferença salarial entram na hora normal. */
  const baseHora = (ym: string) =>
    integrantes.reduce((t, p) => {
      const j = janela(p);
      if (diasDentro(ym, j.de, j.ate) === 0) return t;
      const extra =
        p.tipo === 'PERICULOSIDADE'
          ? adicionalPericulosidade(p, ym)
          : p.tipo === 'INSALUBRIDADE'
            ? adicionalInsalubridade(p, ym)
            : p.valor;
      return t + extra;
    }, salarioEm(c, ym));

  /** Hora normal do mês; quando o divisor muda no meio dele, as horas são divididas pelos dias de cada trecho. */
  const horaNormal = (ym: string, j: Janela) => baseHora(ym) * trechos(c, ym, j).reduce((t, x) => t + x.peso / x.divisor, 0);
  /** Fator do repouso no mês, ponderado pelo valor das horas em cada trecho */
  const repousoDoMes = (ym: string, j: Janela) => {
    const partes = trechos(c, ym, j);
    if (partes.every((x) => !x.dois)) return fatorDsr(`${ym}-01`, fimDoMes(ym));
    const inteiro = (x: (typeof partes)[number]) =>
      x.dois
        ? calc.repouso === 'PORTARIA'
          ? 1 / 6
          : fatorDsr(ym === ymDe(INICIO_EC141) ? INICIO_EC141 : `${ym}-01`, fimDoMes(ym), true)
        : fatorDsr(`${ym}-01`, somaDias(INICIO_EC141, -1));
    const valor = partes.reduce((t, x) => t + x.peso / x.divisor, 0);
    return partes.reduce((t, x) => t + (x.peso / x.divisor) * inteiro(x), 0) / valor;
  };
  let escolheRepouso = false;

  for (const p of calc.pedidos) {
    const j = janela(p);
    const horas = (ym: string, prop: number) => p.horasPorMes[ym] ?? p.horas * prop;
    const base = { id: p.id, origem: '', assunto: ASSUNTO[p.tipo], caracteristica: 'COMUM' as const };
    const pct = p.percentual.toLocaleString('pt-BR');
    const divisores = [...new Set([maior(j.de, c.admissao), ...FASES_EC141.map((f) => f.desde).filter((d) => d > j.de && d <= j.ate)].map((d) => divisorEm(c, d)))];
    const baseDaHora = `base ÷ ${divisores.length > 1 ? `${divisores.join(', depois ')}, pela EC nº 141/2026` : divisores[0]}`;

    if (p.tipo === 'UNICA') {
      if (prescricao && p.de < prescricao) avisos.push(`${p.nome}: vencida antes de ${br(prescricao)}, ficou fora pela prescrição.`);
      else {
        const oc = incluir(
          { ...base, nome: p.nome, memoria: `Valor único, vencido em ${br(p.de)}`, inss: p.salarial, irpf: p.salarial },
          [{ ym: ymDe(p.de), devido: p.valor, pago: 0 }]
        );
        if (p.salarial) somarFgts(oc);
      }
      continue;
    }
    if (p.valorPorMes) {
      const oc = incluir(
        {
          ...base,
          assunto: p.assunto ?? base.assunto,
          caracteristica: p.caracteristica ?? base.caracteristica,
          nome: p.nome,
          memoria: 'Valores mensais do arquivo .PJC',
          inss: p.salarial,
          irpf: p.salarial,
        },
        Object.entries(p.valorPorMes)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([ym, devido]) => ({ ym, devido, pago: 0 }))
      );
      if (p.salarial) somarFgts(oc);
      continue;
    }
    if (j.de > j.ate) {
      avisos.push(`${p.nome}: todo o período está prescrito.`);
      continue;
    }

    if (p.tipo === 'FGTS_NAO_DEPOSITADO') {
      const fgts = mensal(j, (ym, prop) => {
        const decimo = ym.endsWith('-12') ? (salarioEm(c, ym) * avos13(+ym.slice(0, 4), c.admissao, fim)) / 12 : 0;
        return (salarioEm(c, ym) * prop + decimo) * 0.08;
      });
      const semNatureza = { inss: false, irpf: false };
      const oc = incluir(
        { ...base, ...semNatureza, nome: p.nome, memoria: '8% do salário do mês e, em dezembro, também do 13º' },
        fgts
      );
      if (pctMulta) {
        incluir(
          {
            ...base,
            ...semNatureza,
            id: `${p.id}-multa`,
            origem: p.id,
            assunto: 1998,
            nome: `Multa de ${pctMulta}% sobre ${minuscula(p.nome)}`,
            memoria: `${pctMulta}% do FGTS de cada mês, com a mesma correção (OJ 42 da SDI-1)`,
          },
          oc.map((o) => ({ ...o, devido: (o.devido * pctMulta) / 100 }))
        );
      }
      continue;
    }

    let memoria = '';
    let oc: Ocorrencia[] = [];
    let salarial = true;
    if (p.tipo === 'HORAS_EXTRAS' || p.tipo === 'INTERVALO') {
      memoria = `Hora normal (${baseDaHora}) + ${pct}%, pela quantidade de horas do mês`;
      oc = mensal(j, (ym, prop) => horaNormal(ym, j) * (1 + p.percentual / 100) * horas(ym, prop));
      if (p.tipo === 'INTERVALO') {
        salarial = false;
        memoria += '; natureza indenizatória (art. 71, § 4º, da CLT)';
        if (j.de < REFORMA) avisos.push(`${p.nome}: antes de 11/11/2017 a parcela tinha natureza salarial (Súmula 437 do TST). Lance esse trecho como horas extras.`);
      }
    } else if (p.tipo === 'ADICIONAL_NOTURNO') {
      memoria = `${pct}% da hora normal (${baseDaHora}), pela quantidade de horas noturnas do mês`;
      oc = mensal(j, (ym, prop) => horaNormal(ym, j) * (p.percentual / 100) * horas(ym, prop));
    } else if (p.tipo === 'INSALUBRIDADE') {
      memoria = `${pct}% ${p.base ? 'da base informada' : 'do salário mínimo do mês'}`;
      oc = mensal(j, (ym, prop) => adicionalInsalubridade(p, ym) * prop);
    } else if (p.tipo === 'PERICULOSIDADE') {
      memoria = `${pct}% do salário do mês`;
      oc = mensal(j, (ym, prop) => adicionalPericulosidade(p, ym) * prop);
    } else {
      memoria = 'Valor mensal informado, proporcional nos meses incompletos';
      salarial = p.tipo === 'DIFERENCA_SALARIAL' || p.salarial;
      oc = mensal(j, (_, prop) => p.valor * prop);
    }

    if (p.pagoPorMes) {
      const pagos = p.pagoPorMes;
      oc = oc.map((o) => ({ ...o, pago: pagos[o.ym] ?? 0 }));
      memoria += ', menos o pago no contracheque';
    }

    const lancadas = incluir({ ...base, nome: p.nome, memoria, inss: salarial, irpf: salarial }, oc);
    if (salarial) somarFgts(lancadas);
    if (!p.reflexos || !salarial || !lancadas.length) continue;

    // ---- Reflexos ------------------------------------------------------------------------
    const reflexo = (sufixo: string, nome: string, mem: string, assunto: number, oc2: Ocorrencia[], extra: Partial<Verba> = {}) =>
      incluir(
        {
          ...base,
          id: `${p.id}-${sufixo}`,
          origem: p.id,
          nome: `${nome} – reflexo de ${minuscula(p.nome)}`,
          memoria: mem,
          assunto,
          inss: true,
          irpf: true,
          ...extra,
        },
        oc2
      );

    const media = new Map(lancadas.map((o) => [o.ym, o.devido - o.pago]));
    if (p.dsr) {
      const dois = c.ec141 && j.ate >= INICIO_EC141;
      escolheRepouso ||= dois;
      const antes = 'valor do mês ÷ dias úteis (segunda a sábado) × domingos e feriados nacionais';
      const depois = calc.repouso === 'PORTARIA' ? 'um sexto do valor' : 'valor ÷ dias úteis (segunda a sexta) × sábados, domingos e feriados nacionais';
      const dsr = reflexo(
        'dsr',
        'DSR',
        !dois ? antes.replace('v', 'V') : j.de >= INICIO_EC141 ? depois.replace(/^./, (l) => l.toUpperCase()) : `Até 15/12/2026, ${antes}; depois, ${depois}`,
        ASSUNTO[p.tipo],
        lancadas.map((o) => ({ ym: o.ym, devido: (o.devido - o.pago) * repousoDoMes(o.ym, j), pago: 0 }))
      );
      somarFgts(dsr);
      // OJ 394 da SDI-1: o DSR majorado repercute nas demais verbas só no trabalho prestado a partir de 20/03/2023
      for (const o of dsr) {
        if (o.ym < INICIO_DSR_OJ394) continue;
        const parte = o.ym === INICIO_DSR_OJ394 ? 12 / 31 : 1;
        media.set(o.ym, (media.get(o.ym) ?? 0) + o.devido * parte);
      }
    }
    const somar = (de: string, ate: string) => {
      let t = 0;
      for (const [ym, v] of media) if (ym >= de && ym <= ate) t += v;
      return t;
    };
    const projetado = encerrado ? fimProjetado(c) : fim;

    // 13º
    const decimos: Ocorrencia[] = [];
    for (let ano = +inicio.slice(0, 4); ano <= +fim.slice(0, 4); ano++) {
      const trabalhados = avos13(ano, c.admissao, fim);
      if (!trabalhados) continue;
      const comAviso = avos13(ano, c.admissao, projetado);
      const ultimoAno = ano === +fim.slice(0, 4);
      // No contrato ativo, o 13º do ano corrente só entra se dezembro já venceu
      if (ultimoAno && !encerrado && fim.slice(5, 7) !== '12') continue;
      const virada = ultimoAno && projetado.slice(0, 4) > fim.slice(0, 4) ? avos13(ano + 1, c.admissao, projetado) : 0;
      decimos.push({
        ym: ultimoAno ? ymSaida : `${ano}-12`,
        devido: ((somar(`${ano}-01`, `${ano}-12`) / trabalhados) * (comAviso + virada)) / 12,
        pago: 0,
      });
    }
    if (c.motivo !== 'JUSTA_CAUSA') {
      somarFgts(
        reflexo('13', '13º salário', 'Média do ano pelos avos do ano', 2666, decimos, {
          caracteristica: 'DECIMO_TERCEIRO_SALARIO',
        })
      );
    } else {
      const anteriores = decimos.filter((o) => o.ym !== ymSaida || o.ym.endsWith('-12'));
      somarFgts(
        reflexo('13', '13º salário', 'Média do ano pelos avos do ano', 2666, anteriores, {
          caracteristica: 'DECIMO_TERCEIRO_SALARIO',
        })
      );
    }

    // Férias + 1/3
    const gozadas: Ocorrencia[] = [];
    const indenizadas: Ocorrencia[] = [];
    for (let k = 0; ; k++) {
      const pa = somaAnos(c.admissao, k);
      if (pa > fim) break;
      const fimPa = somaDias(somaAnos(c.admissao, k + 1), -1);
      const completo = fimPa <= fim;
      if (!completo && (!encerrado || c.motivo === 'JUSTA_CAUSA')) break;
      const avos = completo ? 12 : avosFerias(pa, projetado);
      const trabalhados = completo ? 12 : Math.max(1, avosFerias(pa, fim));
      const total = somar(ymDe(pa), somaMeses(ymDe(pa), 11));
      const valor = ((total / trabalhados) * avos * 4) / 3 / 12;
      const fimConcessivo = somaDias(somaAnos(c.admissao, k + 2), -1);
      if (fimConcessivo <= fim) gozadas.push({ ym: ymDe(fimConcessivo), devido: valor, pago: 0 });
      else if (encerrado) indenizadas.push({ ym: ymSaida, devido: valor, pago: 0 });
    }
    const memFerias = 'Média do período aquisitivo + 1/3, no fim do período concessivo ou na saída, o que vier antes';
    somarFgts(reflexo('ferias', 'Férias + 1/3', memFerias, 2662, gozadas));
    reflexo('ferias-ind', 'Férias indenizadas + 1/3', memFerias, 2662, unir(indenizadas), { inss: false, irpf: false });

    // Aviso prévio
    if (encerrado && temAviso(c)) {
      const n = Math.min(12, meses(ymDe(c.admissao), ymSaida).length);
      const mediaMensal = somar(somaMeses(ymSaida, -(n - 1)), ymSaida) / n;
      const parte = c.motivo === 'ACORDO' ? 0.5 : 1;
      somarFgts(
        reflexo(
          'aviso',
          'Aviso prévio',
          `Média dos últimos ${n} meses ÷ 30 × ${diasAviso(c)} dias${parte < 1 ? ', pela metade' : ''}`,
          2641,
          [{ ym: ymSaida, devido: (mediaMensal / 30) * diasAviso(c) * parte, pago: 0 }],
          { inss: false, irpf: false }
        ),
        false
      );
    }
  }

  // ---- Verbas rescisórias -----------------------------------------------------------------
  if (encerrado && calc.rescisorias.ativo) {
    const r = calc.rescisorias;
    if (prescricao && c.demissao < prescricao) avisos.push('Verbas rescisórias: a saída é anterior ao marco da prescrição, e elas ficaram fora.');
    else {
      const lista = apurarRescisorias(calc);
      for (const v of lista) {
        const oc = incluir(v, [{ ym: ymSaida, devido: v.valor, pago: r.pago[v.chave] ?? 0 }]);
        if (v.chave === 'saldo' || v.chave === 'decimo') somarFgts(oc);
        if (v.chave === 'aviso') somarFgts(oc, false);
      }
    }
  }

  // ---- FGTS sobre as verbas ---------------------------------------------------------------
  if (calc.fgtsSobreVerbas) {
    const competencias = [...new Set([...baseFgts.keys(), ...baseSemMulta.keys()])].sort();
    const semNatureza = { origem: '', caracteristica: 'COMUM' as const, inss: false, irpf: false };
    incluir(
      { ...semNatureza, id: 'fgts', nome: 'FGTS sobre as verbas', memoria: '8% das verbas salariais, reflexos e aviso prévio', assunto: 2029 },
      competencias.map((ym) => ({ ym, devido: ((baseFgts.get(ym) ?? 0) + (baseSemMulta.get(ym) ?? 0)) * 0.08, pago: 0 }))
    );
    if (pctMulta) {
      incluir(
        {
          ...semNatureza,
          id: 'fgts-multa',
          origem: 'fgts',
          nome: `Multa de ${pctMulta}% sobre o FGTS das verbas`,
          memoria: `${pctMulta}% do FGTS de cada mês, sem o do aviso indenizado (OJ 42 da SDI-1)`,
          assunto: 1998,
        },
        competencias.map((ym) => ({ ym, devido: ((baseFgts.get(ym) ?? 0) * 0.08 * pctMulta) / 100, pago: 0 }))
      );
    }
  }

  const tipos = new Set(calc.pedidos.map((p) => p.tipo));
  if (tipos.has('INSALUBRIDADE') && tipos.has('PERICULOSIDADE')) {
    avisos.push('Insalubridade e periculosidade não se somam: a CLT manda optar por um dos adicionais (art. 193, § 2º).');
  }
  if (prescricao && prescricao > c.admissao) avisos.push(`Parcelas anteriores a ${br(prescricao)} ficaram fora pela prescrição de cinco anos.`);
  if (encerrado && c.ajuizamento > somaAnos(c.demissao, 2)) {
    avisos.push('O ajuizamento passou de dois anos da saída: confira a prescrição bienal (art. 7º, XXIX, da Constituição).');
  }
  return { verbas, erros, avisos: [...new Set(avisos)], prescricao, escolheRepouso };
}

const br = (iso: string) => iso.split('-').reverse().join('/');
const minuscula = (s: string) => (/^[A-ZÀ-Ú]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
const unir = (oc: Ocorrencia[]): Ocorrencia[] =>
  oc.length ? [{ ym: oc[0].ym, devido: oc.reduce((t, o) => t + o.devido, 0), pago: 0 }] : [];

interface VerbaRescisoria extends Omit<Verba, 'ocorrencias'> {
  chave: RescisoriaId;
  valor: number;
}

/** Parcelas devidas em cada forma de saída. */
export function rescisoriasCabiveis(motivo: Contrato['motivo']): RescisoriaId[] {
  const comum: RescisoriaId[] = ['feriasVencidas', 'feriasDobro', 'multa477', 'multa467'];
  switch (motivo) {
    case 'SEM_JUSTA_CAUSA':
    case 'RESCISAO_INDIRETA':
    case 'ACORDO':
      return ['saldo', 'aviso', 'decimo', 'feriasProporcionais', 'multaFgts', ...comum];
    case 'PEDIDO_DEMISSAO':
    case 'PRAZO_DETERMINADO':
      return ['saldo', 'decimo', 'feriasProporcionais', ...comum];
    case 'JUSTA_CAUSA':
      return ['saldo', ...comum];
    default:
      return [];
  }
}

export function apurarRescisorias(calc: CalculoTrabalhista): VerbaRescisoria[] {
  const c = calc.contrato;
  const r = calc.rescisorias;
  const salario = salarioEm(c, ymDe(c.demissao));
  const remuneracao = salario + c.mediaVariavel;
  const projetado = fimProjetado(c);
  const cabiveis = rescisoriasCabiveis(c.motivo).filter((id) => r.incluir[id] && (id !== 'aviso' || c.avisoIndenizado));
  const lista: VerbaRescisoria[] = [];
  const por = (chave: RescisoriaId, nome: string, assunto: number, valor: number, memoria: string, salarial: boolean, decimo = false) => {
    if (!cabiveis.includes(chave) || !(valor > 0)) return;
    lista.push({
      chave,
      id: `resc-${chave}`,
      origem: '',
      nome,
      memoria,
      assunto,
      caracteristica: decimo ? 'DECIMO_TERCEIRO_SALARIO' : 'COMUM',
      inss: salarial,
      irpf: salarial,
      valor: cent(valor),
    });
  };
  const avosTexto = (n: number) => `${n}/12`;

  const inicioMes = maior(c.admissao, `${ymDe(c.demissao)}-01`);
  const corridos = diasDentro(ymDe(c.demissao), inicioMes, c.demissao);
  const dias = corridos === diasNoMes(ymDe(c.demissao)) ? 30 : Math.min(30, corridos);
  por('saldo', 'Saldo de salário', 8823, (salario / 30) * dias, `${dias} dias do mês da saída`, true);

  const nAviso = diasAviso(c);
  const metade = c.motivo === 'ACORDO' ? 0.5 : 1;
  por('aviso', 'Aviso prévio indenizado', 2641, (remuneracao / 30) * nAviso * metade,
    `${nAviso} dias (Lei nº 12.506/2011)${metade < 1 ? ', pela metade (art. 484-A da CLT)' : ''}`, false);

  const ano = +c.demissao.slice(0, 4);
  let avos = avos13(ano, c.admissao, projetado);
  if (+projetado.slice(0, 4) > ano) avos += avos13(ano + 1, c.admissao, projetado);
  por('decimo', '13º salário proporcional', 8820, (remuneracao * avos) / 12, `${avosTexto(avos)}, com a projeção do aviso`, true, true);

  let k = 0;
  while (somaDias(somaAnos(c.admissao, k + 1), -1) <= projetado) k++;
  // O período que só se completa com a projeção do aviso é cobrado aqui como 12/12
  const soPelaProjecao = k > 0 && somaDias(somaAnos(c.admissao, k), -1) > c.demissao ? 1 : 0;
  const vencidos = Math.max(0, Math.min(r.periodosVencidos, k - soPelaProjecao));
  const dobro = Math.min(r.periodosEmDobro, vencidos);
  por('feriasVencidas', 'Férias vencidas + 1/3', 2662, (remuneracao * vencidos * 4) / 3, `${vencidos} período(s) completo(s)`, false);
  por('feriasDobro', 'Dobra das férias', 2662, (remuneracao * dobro * 4) / 3, `Dobra de ${dobro} período(s) (art. 137 da CLT)`, false);
  const nFerias = soPelaProjecao * 12 + avosFerias(somaAnos(c.admissao, k), projetado);
  por('feriasProporcionais', 'Férias proporcionais + 1/3', 8821, ((remuneracao * nFerias) / 12) * (4 / 3),
    `${avosTexto(nFerias)}, com a projeção do aviso`, false);

  const pct = percentualMultaFgts(c);
  por('multaFgts', `Multa de ${pct}% do FGTS depositado`, 1998, (r.saldoFgts * pct) / 100, `${pct}% do saldo para fins rescisórios`, false);

  const base467 = lista.reduce((t, v) => t + Math.max(0, v.valor - (r.pago[v.chave] ?? 0)), 0);
  por('multa467', 'Multa do art. 467 da CLT', 2210, base467 / 2, '50% das verbas rescisórias não pagas; exige parcela incontroversa', false);
  por('multa477', 'Multa do art. 477 da CLT', 2212, remuneracao, 'Uma remuneração mensal, com as parcelas salariais (TST, Tema 142), por atraso no acerto', false);
  return lista;
}
