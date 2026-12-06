import type { ImputationRow, ParcelResult, UpdateRegime } from '../types/calculator';
import { calculateSingleAmount, type CalcContext } from './calculator';

/**
 * Imputação dos pagamentos na data em que foram feitos (arts. 354 e 355 do CC).
 *
 * Em cada pagamento, o débito vencido é apurado naquela data; o valor pago quita primeiro os juros
 * vencidos e só o excedente abate o capital, começando pelas dívidas mais antigas. O saldo de capital
 * segue com correção e juros; os juros vencidos e não pagos seguem só com correção (sem juros sobre
 * juros). Pagamento que exceda todo o débito vencido vira crédito do devedor, atualizado como no método
 * em paralelo.
 *
 * Nas faixas de SELIC englobada, a SELIC acumulada entra como juros vencidos (é a taxa de juros do
 * art. 406 do CC, que já embute a correção); o capital fica corrigido apenas pelos índices de correção
 * da faixa (ex.: INPC antes do termo inicial dos juros). Assim, a consolidação na data do pagamento não
 * faz a SELIC passada render juros depois.
 */

interface Chunk {
  /** Parcela de origem (para ordem cronológica e rótulo) */
  sourceId: string;
  sourceDate: string;
  kind: 'capital' | 'juros';
  amount: number;
  /** Data em que `amount` está expresso */
  ref: string;
  interestStart: string;
  regime: UpdateRegime | undefined;
}

export interface ImputationInput {
  debts: ParcelResult[];
  payments: ParcelResult[];
  baseDate: string;
  regimeOf: (pr: ParcelResult) => UpdateRegime | undefined;
  ctx: CalcContext;
}

export interface ImputationOutput {
  rows: ImputationRow[];
  /** Débito líquido na data-base, após todas as imputações (capital + juros) */
  netDebt: number;
  /** Parte do débito líquido que corresponde a juros (vencidos e não pagos + juros posteriores) */
  netInterest: number;
  /** Efeito de cada pagamento na data-base (redução do débito + eventual crédito excedente atualizado) */
  effectById: Map<string, number>;
  /** Crédito do devedor (pagamentos excedentes), atualizado */
  credit: number;
}

function evalChunk(ch: Chunk, at: string, ctx: CalcContext): { capital: number; juros: number } {
  if (ch.ref >= at) return ch.kind === 'capital' ? { capital: ch.amount, juros: 0 } : { capital: 0, juros: ch.amount };
  if (ch.kind === 'juros') {
    // Juros vencidos não pagos: só correção monetária (termo inicial dos juros na própria data final)
    const r = calculateSingleAmount(ch.amount, ch.ref, at, at, ch.regime, ctx);
    return { capital: 0, juros: r.correctedAmount };
  }
  const r = calculateSingleAmount(ch.amount, ch.ref, at, ch.interestStart, ch.regime, ctx);
  return {
    capital: r.baseCorrected,
    juros: r.correctedAmount - r.baseCorrected + r.interestAmount + r.compensatoryAmount,
  };
}

function totalAt(chunks: Chunk[], at: string, ctx: CalcContext) {
  let capital = 0;
  let juros = 0;
  for (const ch of chunks) {
    const v = evalChunk(ch, at, ctx);
    capital += v.capital;
    juros += v.juros;
  }
  return { capital, juros };
}

export function imputePayments({ debts, payments, baseDate, regimeOf, ctx }: ImputationInput): ImputationOutput {
  let chunks: Chunk[] = debts
    .filter((d) => d.parcel.date && d.amountInReais > 0)
    .map((d) => ({
      sourceId: d.parcel.id,
      sourceDate: d.parcel.date,
      kind: 'capital' as const,
      amount: d.amountInReais,
      ref: d.parcel.date,
      interestStart: d.effectiveInterestStart || d.parcel.date,
      regime: regimeOf(d),
    }));

  const rows: ImputationRow[] = [];
  const effectById = new Map<string, number>();
  let credit = 0;
  let prevNet = (() => {
    const t = totalAt(chunks, baseDate, ctx);
    return t.capital + t.juros;
  })();

  const ordered = [...payments]
    .filter((p) => p.parcel.date && p.parcel.date <= baseDate && p.amountInReais > 0)
    .sort((a, b) => (a.parcel.date < b.parcel.date ? -1 : a.parcel.date > b.parcel.date ? 1 : 0));

  for (const pay of ordered) {
    const t = pay.parcel.date;
    const due = chunks.filter((c) => c.sourceDate <= t);
    const later = chunks.filter((c) => c.sourceDate > t);

    // Débito vencido na data do pagamento, por fração (capital e juros de cada parcela)
    const parts = due.map((c) => ({ c, v: evalChunk(c, t, ctx) }));
    const dueCapital = parts.reduce((a, p) => a + p.v.capital, 0);
    const dueInterest = parts.reduce((a, p) => a + p.v.juros, 0);

    let remaining = pay.amountInReais;
    // 1) Juros vencidos, das dívidas mais antigas para as mais recentes (arts. 354 e 355)
    const byAge = [...parts].sort((a, b) => (a.c.sourceDate < b.c.sourceDate ? -1 : a.c.sourceDate > b.c.sourceDate ? 1 : 0));
    const interestLeft = new Map<Chunk, number>();
    const capitalLeft = new Map<Chunk, number>();
    let toInterest = 0;
    for (const p of byAge) {
      const use = Math.min(remaining, p.v.juros);
      remaining -= use;
      toInterest += use;
      interestLeft.set(p.c, p.v.juros - use);
    }
    // 2) Capital, também das mais antigas para as mais recentes
    let toCapital = 0;
    for (const p of byAge) {
      const use = Math.min(remaining, p.v.capital);
      remaining -= use;
      toCapital += use;
      capitalLeft.set(p.c, p.v.capital - use);
    }

    // Reconstitui as frações na data do pagamento (agrupadas por parcela de origem)
    const rebased: Chunk[] = [];
    const bySource = new Map<string, { capital: number; juros: number; tpl: Chunk }>();
    for (const p of parts) {
      const acc = bySource.get(p.c.sourceId) || { capital: 0, juros: 0, tpl: p.c };
      acc.capital += capitalLeft.get(p.c) ?? 0;
      acc.juros += interestLeft.get(p.c) ?? 0;
      if (p.c.kind === 'capital') acc.tpl = p.c;
      bySource.set(p.c.sourceId, acc);
    }
    for (const [sourceId, acc] of bySource) {
      const tpl = acc.tpl;
      if (acc.capital > 1e-9) {
        rebased.push({
          ...tpl,
          sourceId,
          kind: 'capital',
          amount: acc.capital,
          ref: t,
          interestStart: tpl.interestStart > t ? tpl.interestStart : t,
        });
      }
      if (acc.juros > 1e-9) {
        rebased.push({ ...tpl, sourceId, kind: 'juros', amount: acc.juros, ref: t });
      }
    }
    chunks = [...rebased, ...later];

    // Excedente: crédito do devedor, atualizado pelo regime do pagamento desde a data do pagamento
    let excessUpdated = 0;
    if (remaining > 1e-9) {
      const reg = regimeOf(pay);
      const start = pay.effectiveInterestStart && pay.effectiveInterestStart > t ? pay.effectiveInterestStart : t;
      excessUpdated = calculateSingleAmount(remaining, t, baseDate, start, reg, ctx).subtotal;
      credit += excessUpdated;
    }

    const after = totalAt(rebased, t, ctx);
    const netNow = (() => {
      const x = totalAt(chunks, baseDate, ctx);
      return x.capital + x.juros;
    })();
    effectById.set(pay.parcel.id, prevNet - netNow + excessUpdated);
    prevNet = netNow;

    rows.push({
      paymentId: pay.parcel.id,
      date: t,
      description: pay.parcel.description,
      amount: pay.amountInReais,
      dueCapital,
      dueInterest,
      toInterest,
      toCapital,
      excess: remaining > 1e-9 ? remaining : 0,
      capitalAfter: after.capital,
      interestAfter: after.juros,
    });
  }

  const final = totalAt(chunks, baseDate, ctx);
  return {
    rows,
    netDebt: final.capital + final.juros,
    netInterest: final.juros,
    effectById,
    credit,
  };
}
