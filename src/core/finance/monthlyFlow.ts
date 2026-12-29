import type { Expense, Payment } from '../../types';
import { sumMoney } from './money';

export interface MonthFlow {
  /** YYYY-MM */
  month: string;
  collected: number;
  spent: number;
}

export interface MonthlyFlow {
  /** Oldest first, with no month skipped between the first and the last. */
  months: MonthFlow[];
  /** Months with records that were left out because the period is longer than what is shown. */
  earlier: number;
}

const monthOf = (value?: string) => {
  const month = (value ?? '').slice(0, 7);
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : null;
};

const next = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};

/**
 * What was collected and what was spent in each month, for a chart. A month with no records stays in, at zero, so the
 * time axis is even; a long project shows its last `max` months and says how many came before them.
 * Records without a valid date are not placed in any month.
 */
export function monthlyFlow(payments: readonly Payment[], expenses: readonly Expense[], max = 12): MonthlyFlow {
  const collected = new Map<string, number[]>();
  const spent = new Map<string, number[]>();
  const put = (into: Map<string, number[]>, date: string | undefined, amount: number) => {
    const month = monthOf(date);
    if (month) into.set(month, [...(into.get(month) ?? []), amount]);
  };
  for (const p of payments) put(collected, p.paymentDate, p.amount);
  for (const e of expenses) put(spent, e.date, e.amount);

  const withRecords = [...new Set([...collected.keys(), ...spent.keys()])].sort();
  if (withRecords.length === 0) return { months: [], earlier: 0 };
  const last = withRecords[withRecords.length - 1];
  const all: string[] = [];
  // A mistyped year (0202 for 2020) must not build an endless axis: only the last `max` months are ever kept.
  const [ly, lm] = last.split('-').map(Number);
  const start = ly * 12 + (lm - 1) - (max - 1);
  const floor = `${String(Math.floor(start / 12)).padStart(4, '0')}-${String((start % 12) + 1).padStart(2, '0')}`;
  for (let m = withRecords.find((x) => x >= floor)!; m <= last; m = next(m)) all.push(m);
  return {
    months: all.map((month) => ({ month, collected: sumMoney(collected.get(month) ?? []), spent: sumMoney(spent.get(month) ?? []) })),
    earlier: withRecords.filter((m) => m < all[0]).length,
  };
}

/** Round axis steps (1, 2, 2.5 or 5 times a power of ten) that cover `highest` in at most `count` steps. */
export function axisTicks(highest: number, count = 4): number[] {
  if (!(highest > 0)) return [0];
  const rough = highest / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5, 10].find((f) => f * power >= rough - 1e-9) ?? 10) * power;
  const ticks = [0];
  while (ticks[ticks.length - 1] < highest - 1e-9) ticks.push(Math.round(step * ticks.length * 1000) / 1000);
  return ticks;
}
