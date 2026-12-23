import type { ImputationRow, ParcelResult, UpdateRegime } from '../types/calculator';
import { calculateSingleAmount, type CalcContext } from './calculator';

/**
 * Imputação dos pagamentos na data em que foram feitos (arts. 354 e 355 do CC).
 *
 * Em cada pagamento, o débito vencido é apurado naquela data; o valor pago quita primeiro os juros
 * vencidos e só o excedente abate o capital, começando pelas dívidas mais antigas. O saldo de capital
 * segue com correção e juros; os juros vencidos e não pagos seguem só com correção (sem juros sobre
 * juros), salvo nas faixas em que o próprio regime capitaliza ou consolida os juros. Pagamento que exceda todo o débito vencido vira crédito do devedor, atualizado como no método
 * em paralelo.
 *
 * Nas faixas de SELIC englobada, a SELIC acumulada entra como juros vencidos (é a taxa de juros do
 * art. 406 do CC, que já embute a correção); o capital fica corrigido apenas pelos índices de correção
 * da faixa (ex.: INPC antes do termo inicial dos juros). Assim, a consolidação na data do pagamento não
 * faz a SELIC passada render juros depois.
 */

/** Saldo de uma dívida em certa data, decomposto pelo que cada fração ainda pode render. */
interface DebtState {
  id: string;
  /** Data da dívida (ordem cronológica e vencimento) */
  date: string;
  /** Data em que os valores abaixo estão expressos */
  ref: string;
  interestStart: string;
  regime: UpdateRegime | undefined;
  capital: number;
  /** Juros simples anteriores à SELIC: integram a base da SELIC quando ela é consolidada */
  interestPre: number;
  /** Demais juros simples e compensatórios: só correção */
  interestPost: number;
  /** Juros de faixa com capitalização: rendem nas faixas compostas seguintes */
  interestCompound: number;
  /** SELIC simples vencida: nunca rende nova SELIC */
  selicSimple: number;
  /** SELIC composta vencida: rende nas faixas compostas seguintes */
  selicCompound: number;
  selicStarted: boolean;
}

const INTEREST_KEYS = ['interestPre', 'interestPost', 'interestCompound', 'selicSimple', 'selicCompound'] as const;

const interestOf = (d: DebtState) => INTEREST_KEYS.reduce((a, k) => a + d[k], 0);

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

const byDate = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Leva o saldo até `at`. Um pagamento irrisório não altera o resultado: a soma das etapas reproduz o
 * cálculo direto, porque cada fração segue rendendo exatamente o que renderia sem o corte.
 */
function advance(d: DebtState, at: string, includeEnd: boolean, ctx: CalcContext): DebtState {
  if (d.ref >= at) return d;
  const includeStart = d.regime?.includeStartMonth ?? true;
  const p = calculateSingleAmount(1, d.ref, at, d.interestStart, d.regime, ctx, { includeStart, includeEnd }).parts;
  const c = p.correction;
  const selicC = p.selicCompoundFactor - 1;
  // Juros anteriores que integram a base consolidada da SELIC
  const consolidated = p.selicConsolidated ? d.interestPre + d.interestCompound * p.compoundAtSelicStart : 0;
  const selicBase = d.capital * p.selicBase + consolidated;
  const before = d.capital * p.simpleBeforeSelic;
  // SELIC como teto: vence como SELIC simples e, na base consolidada, alcança os juros já vencidos
  const capSelic =
    d.capital * p.capSelic +
    (d.interestPre + d.interestPost) * p.capSelicOnInterest +
    d.interestCompound * p.capSelicOnCompound;
  return {
    ...d,
    ref: at,
    capital: d.capital * c,
    interestPre: c * (d.interestPre + (d.selicStarted ? 0 : before)),
    interestPost:
      c * (d.interestPost + d.capital * (p.simpleAfterSelic + p.compensatory) + (d.selicStarted ? before : 0)),
    interestCompound: c * (d.interestCompound * p.compoundFactor + d.capital * (p.compoundFactor - 1)),
    selicSimple: c * (d.selicSimple + selicBase * p.selicSimple + capSelic),
    selicCompound: c * (d.selicCompound * p.selicCompoundFactor + selicBase * selicC),
    selicStarted: d.selicStarted || p.selicStarted,
  };
}

export function imputePayments({ debts, payments, baseDate, regimeOf, ctx }: ImputationInput): ImputationOutput {
  let states: DebtState[] = debts
    .filter((d) => d.amountInReais > 0)
    .map((d) => {
      // Dívida sem data: entra pelo valor nominal na data-base, como na tabela de parcelas
      const date = d.parcel.date || baseDate;
      return {
        id: d.parcel.id,
        date,
        ref: date,
        interestStart: d.effectiveInterestStart || date,
        regime: regimeOf(d),
        capital: d.amountInReais,
        interestPre: 0,
        interestPost: 0,
        interestCompound: 0,
        selicSimple: 0,
        selicCompound: 0,
        selicStarted: false,
      };
    });

  /** Débito na data-base se não houver mais nenhum pagamento */
  const atBase = () => {
    let capital = 0;
    let interest = 0;
    for (const d of states) {
      const f = advance(d, baseDate, d.regime?.includeEndMonth ?? false, ctx);
      capital += f.capital;
      interest += interestOf(f);
    }
    return { capital, interest, net: capital + interest };
  };

  /**
   * O mês do pagamento conta uma só vez. Segue a regra do regime para o mês da parcela, a mesma que
   * vale para o pagamento no método em paralelo: se esse mês é aplicado, fica para depois do pagamento;
   * se não é, já está no débito apurado (salvo no mês da data-base, quando o regime também o exclui).
   */
  const countsPaymentMonth = (r: UpdateRegime | undefined, t: string) =>
    !(r?.includeStartMonth ?? true) && (t.slice(0, 7) !== baseDate.slice(0, 7) || (r?.includeEndMonth ?? false));

  const rows: ImputationRow[] = [];
  const effectById = new Map<string, number>();
  let credit = 0;
  let prevNet = atBase().net;

  const ordered = payments
    .filter((p) => p.parcel.date && p.parcel.date <= baseDate && p.amountInReais > 0)
    .sort((a, b) => byDate(a.parcel.date, b.parcel.date));

  for (const pay of ordered) {
    const t = pay.parcel.date;
    const later = states.filter((d) => d.date > t);
    // Dívidas vencidas na data do pagamento, das mais antigas para as mais recentes (art. 355)
    const due = states
      .filter((d) => d.date <= t)
      .sort((a, b) => byDate(a.date, b.date))
      .map((d) => advance(d, t, countsPaymentMonth(d.regime, t), ctx));
    const dueCapital = due.reduce((a, d) => a + d.capital, 0);
    const dueInterest = due.reduce((a, d) => a + interestOf(d), 0);

    let remaining = pay.amountInReais;
    // 1) Juros vencidos (art. 354); dentro da mesma dívida, proporcionalmente entre as frações
    let toInterest = 0;
    for (const d of due) {
      const owed = interestOf(d);
      const use = Math.min(remaining, owed);
      if (use <= 0) continue;
      const keep = owed - use > 1e-9 ? 1 - use / owed : 0;
      for (const k of INTEREST_KEYS) d[k] *= keep;
      remaining -= use;
      toInterest += use;
    }
    // 2) Capital
    let toCapital = 0;
    for (const d of due) {
      const use = Math.min(remaining, d.capital);
      if (use <= 0) continue;
      d.capital = d.capital - use > 1e-9 ? d.capital - use : 0;
      remaining -= use;
      toCapital += use;
    }
    const capitalAfter = due.reduce((a, d) => a + d.capital, 0);
    const interestAfter = due.reduce((a, d) => a + interestOf(d), 0);
    states = [...due.filter((d) => d.capital > 0 || interestOf(d) > 0), ...later];

    // Excedente: crédito do devedor, atualizado pelo regime do pagamento desde a data do pagamento
    const excess = remaining > 1e-9 ? remaining : 0;
    let excessUpdated = 0;
    if (excess > 0) {
      const start = pay.effectiveInterestStart && pay.effectiveInterestStart > t ? pay.effectiveInterestStart : t;
      excessUpdated = calculateSingleAmount(excess, t, baseDate, start, regimeOf(pay), ctx).subtotal;
      credit += excessUpdated;
    }

    const net = atBase().net;
    effectById.set(pay.parcel.id, prevNet - net + excessUpdated);
    prevNet = net;

    rows.push({
      paymentId: pay.parcel.id,
      date: t,
      description: pay.parcel.description,
      amount: pay.amountInReais,
      dueCapital,
      dueInterest,
      toInterest,
      toCapital,
      excess,
      capitalAfter,
      interestAfter,
    });
  }

  const final = atBase();
  return { rows, netDebt: final.net, netInterest: final.interest, effectById, credit };
}
