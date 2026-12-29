import { describe, expect, it } from 'vitest';
import type { Expense, Payment } from '../../types';
import { axisTicks, monthlyFlow } from './monthlyFlow';

const paid = (paymentDate: string, amount: number) => ({ paymentDate, amount }) as Payment;
const spent = (date: string, amount: number) => ({ date, amount }) as Expense;

describe('monthlyFlow', () => {
  it('adds each month up on its own and keeps the empty months between', () => {
    const flow = monthlyFlow([paid('2026-06-12', 60000), paid('2026-09-20T10:00:00.000Z', 25000)], [spent('2026-06-30', 100.1), spent('2026-06-01', 0.2), spent('2026-09-01', 5)]);
    expect(flow).toEqual({
      earlier: 0,
      months: [
        { month: '2026-06', collected: 60000, spent: 100.3 },
        { month: '2026-07', collected: 0, spent: 0 },
        { month: '2026-08', collected: 0, spent: 0 },
        { month: '2026-09', collected: 25000, spent: 5 },
      ],
    });
  });

  it('crosses the year and shows only the last months of a long project', () => {
    const flow = monthlyFlow([paid('2024-01-05', 1), paid('2025-02-05', 1), paid('2025-12-05', 3), paid('2026-02-05', 9)], [], 12);
    expect(flow.months.map((m) => m.month)).toEqual(['2025-12', '2026-01', '2026-02']);
    expect(flow.months[2]).toEqual({ month: '2026-02', collected: 9, spent: 0 });
    expect(flow.earlier).toBe(2);
  });

  it('leaves out records without a valid date, and a mistyped year does not stretch the axis', () => {
    expect(monthlyFlow([paid('', 5)], [spent('2026-13-01', 5)])).toEqual({ months: [], earlier: 0 });
    expect(monthlyFlow([paid('0202-01-01', 5)], [spent('2026-03-01', 5)])).toEqual({ months: [{ month: '2026-03', collected: 0, spent: 5 }], earlier: 1 });
  });
});

describe('axisTicks', () => {
  it('covers the highest value in round steps', () => {
    expect(axisTicks(85000)).toEqual([0, 25000, 50000, 75000, 100000]);
    expect(axisTicks(60000)).toEqual([0, 20000, 40000, 60000]);
    expect(axisTicks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(axisTicks(0.4)).toEqual([0, 0.1, 0.2, 0.3, 0.4]);
    expect(axisTicks(0)).toEqual([0]);
  });
});
